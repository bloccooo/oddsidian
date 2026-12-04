import { existsSync, realpathSync, rmSync, statSync } from "node:fs";
import { appendFile, copyFile, mkdir, rename, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  type ConflictedFile,
  ConflictsFound,
  type Resolution,
  conflictKind,
  copyPathFor,
  groupStages,
  parseMergeTree,
  supportsMergeTree,
  versionCopyPath
} from "./conflicts";
import { GitSyncError, explainGitFailure } from "./errors";
import { type GitResult, runGit } from "./exec";
import { type SizedFile, TOO_BIG_BYTES, formatSize } from "../large-files";
import { type FileChange, parsePorcelainZ } from "./status";
import { type TextVersions, mergeTexts } from "./text-merge";

/** The team always works on one branch of one remote. No branches, by design. */
export const REMOTE = "origin";
export const BRANCH = "main";
const UPSTREAM = `${REMOTE}/${BRANCH}`;
const NETWORK_TIMEOUT = 5 * 60_000;
/**
 * Commands that may run Git LFS (download or hash big files while checking files out or
 * saving them): as patient as network ones. Killed halfway, they fail the sync every time.
 */
const LFS_TIMEOUT = NETWORK_TIMEOUT;
/** Vault folder (Obsidian's trash, ignored by git) where edits are copied before git cancels something. */
const BACKUP_DIR = ".trash";
/** Message of the commit that combines our changes with teammates' (after a conflict, or over a merge). */
export const COMBINE_MESSAGE = "Combine with teammates' changes";

export interface Author {
  name?: string;
  email?: string;
}

export interface RepoOptions {
  cwd: string;
  /** Path to git, or a getter (so settings changes apply without a reload). */
  gitBinary?: string | (() => string);
  /** Author identity from plugin settings; falls back to the user's git config. */
  author?: () => Author;
}

export interface RepoState {
  changes: FileChange[];
  /** Local commits not yet pushed. */
  ahead: number;
  /** Remote commits not yet pulled (as of the last fetch). */
  behind: number;
  /** Files in local commits that aren't pushed yet. */
  unpushed: string[];
  /** Files teammates changed that we haven't pulled yet (as of the last fetch). */
  incoming: string[];
  /** Files waiting for a choice in conflict mode (set by the plugin, not by git). */
  conflicts?: string[];
  /** A sync was cut off (half-done rebase/merge, or mixed files): "Repair unfinished sync" is needed. */
  needsRepair?: boolean;
}

export interface RepairResult {
  repaired: boolean;
  /** Vault folder with a copy of the edits made before repairing (in .trash), if any. */
  backup: string | null;
  /** "(my unsynced version)" copies kept next to files where unsaved edits clashed. */
  copies: string[];
}

export interface OpResult {
  /** Plain-language summary for a Notice. */
  summary: string;
  pulled: number;
  pushed: number;
}

export class GitRepo {
  readonly cwd: string;
  private readonly gitBinary: () => string;
  private readonly author: () => Author;
  /** Whether this git has `merge-tree --write-tree` (2.38+). Checked once. */
  private mergeTreeOk: boolean | null = null;
  /** The last git command queued (see `run`). */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(opts: RepoOptions) {
    this.cwd = opts.cwd;
    const bin = opts.gitBinary;
    this.gitBinary = typeof bin === "function" ? bin : () => bin ?? "";
    this.author = opts.author ?? (() => ({}));
  }

  // ---------------------------------------------------------------- low level

  /**
   * Runs one git command, after the ones already started have finished. Two git processes at
   * once in the same repo fight over its lock files (`index.lock`, `refs/…lock`) and fail:
   * e.g. the background fetch while Sync fetches, or the status refresh while Sync commits.
   */
  run(args: string[], timeoutMs?: number, input?: string): Promise<GitResult> {
    const next = this.queue.then(() => this.spawn(args, timeoutMs, input));
    this.queue = next.catch(() => undefined);
    return next;
  }

  /**
   * A read-only command for other plugins (Odd Activity's history): not queued, so it doesn't
   * wait behind a slow fetch, and run with `--no-optional-locks` so it never takes a lock.
   */
  runReadOnly(args: string[]): Promise<GitResult> {
    return this.spawn(["--no-optional-locks", ...args]);
  }

  private spawn(args: string[], timeoutMs?: number, input?: string): Promise<GitResult> {
    // Identity on every call: rebases rewrite commits and need a committer too.
    return runGit(this.gitBinary().trim() || "git", this.cwd, [...this.authorArgs(), ...args], { timeoutMs, input });
  }

  /** Run and throw a friendly error on failure. */
  private async must(action: string, args: string[], timeoutMs?: number, input?: string): Promise<string> {
    const r = await this.run(args, timeoutMs, input);
    if (r.code !== 0) throw failure(action, r);
    return r.stdout;
  }

  /** A NUL-separated file list from git (`-z`). */
  private async fileList(action: string, args: string[]): Promise<string[]> {
    return (await this.must(action, args)).split("\0").filter(Boolean);
  }

  private async exists(gitPath: string): Promise<boolean> {
    const r = await this.run(["rev-parse", "--git-path", gitPath]);
    if (r.code !== 0) return false;
    return existsSync(resolve(this.cwd, r.stdout.trim()));
  }

  private async hasRef(ref: string): Promise<boolean> {
    return (await this.run(["rev-parse", "--verify", "--quiet", ref])).code === 0;
  }

  private authorArgs(): string[] {
    const a = this.author();
    const args: string[] = [];
    if (a.name?.trim()) args.push("-c", `user.name=${a.name.trim()}`);
    if (a.email?.trim()) args.push("-c", `user.email=${a.email.trim()}`);
    return args;
  }

  // ---------------------------------------------------------------- checks

  /**
   * Everything that must be true before we touch the repo. Refuses (with a plain-language
   * explanation) rather than doing something half-way.
   */
  async preflight(): Promise<void> {
    const gitV = await this.run(["--version"]);
    if (gitV.code !== 0) {
      throw new GitSyncError(
        "Git isn't installed on this computer (or Obsidian can't find it). Install it from https://git-scm.com and restart Obsidian.",
        gitV.stderr
      );
    }
    const lfsV = await this.run(["lfs", "version"]);
    if (lfsV.code !== 0) {
      throw new GitSyncError(
        "Git LFS isn't installed. Without it, images and other big files would be broken for everyone. " +
          "Install it from https://git-lfs.com (macOS: `brew install git-lfs`) and restart Obsidian.",
        lfsV.stderr
      );
    }
    const top = await this.run(["rev-parse", "--show-toplevel"]);
    if (top.code !== 0) {
      throw new GitSyncError("This vault isn't a git repository yet. Ask a teammate to set it up.", top.stderr);
    }
    // Git reports repo-relative paths, Obsidian vault-relative ones: they must be the same folder.
    if (realpathSync(top.stdout.trim()) !== realpathSync(this.cwd)) {
      throw new GitSyncError(
        `The vault must be the root of its git repository, but the repository starts at ${top.stdout.trim()}. Ask a teammate to fix the setup.`
      );
    }
    if (await this.isInterrupted()) {
      throw new GitSyncError(
        "A previous git operation was left unfinished in this vault. " +
          "Run the command “Git sync: repair unfinished sync” to cancel it cleanly (your files are kept)."
      );
    }
    const mixed = await this.unmergedFiles();
    if (mixed.length) {
      // Saving now would share the "<<<<<<<" conflict markers with the whole team.
      throw new GitSyncError(
        `Your unsaved edits and teammates' changes are mixed together in: ${mixed.join(", ")}. ` +
          "Run the command “Git sync: repair unfinished sync”: it keeps both versions.",
        "",
        mixed
      );
    }
    const branch = await this.run(["symbolic-ref", "--quiet", "--short", "HEAD"]);
    if (branch.code !== 0 || branch.stdout.trim() !== BRANCH) {
      const current = branch.stdout.trim() || "a detached commit";
      throw new GitSyncError(
        `This vault is on “${current}” instead of “${BRANCH}”. Git sync only works on ${BRANCH}; ask a teammate to switch it back.`
      );
    }
    const remote = await this.run(["remote", "get-url", REMOTE]);
    if (remote.code !== 0) {
      throw new GitSyncError(`This vault has no “${REMOTE}” remote configured. Ask a teammate to set it up.`);
    }
    // Make sure LFS filters are active for this repo (cheap, idempotent, local-only).
    const filter = await this.run(["config", "--get", "filter.lfs.process"]);
    if (filter.code !== 0 || !filter.stdout.trim()) {
      await this.must("set up Git LFS", ["lfs", "install", "--local"]);
    }
  }

  private async checkAuthor(): Promise<void> {
    const a = this.author();
    const name = a.name?.trim() || (await this.run(["config", "user.name"])).stdout.trim();
    const email = a.email?.trim() || (await this.run(["config", "user.email"])).stdout.trim();
    if (!name || !email) {
      throw new GitSyncError(
        "Please fill in your name and email first: Settings → Odd Identity (or Settings → Git sync)."
      );
    }
  }

  /** The rebase/merge/cherry-pick left half-done, and how to cancel it; null if none. */
  private async unfinished(): Promise<{ action: string; abort: string[] } | null> {
    if ((await this.exists("rebase-merge")) || (await this.exists("rebase-apply"))) {
      return { action: "cancel the unfinished sync", abort: ["rebase", "--abort"] };
    }
    if (await this.exists("MERGE_HEAD")) return { action: "cancel the unfinished merge", abort: ["merge", "--abort"] };
    if (await this.exists("CHERRY_PICK_HEAD")) {
      return { action: "cancel the unfinished cherry-pick", abort: ["cherry-pick", "--abort"] };
    }
    if (await this.exists("REVERT_HEAD"))
      return { action: "cancel the unfinished revert", abort: ["revert", "--abort"] };
    return null;
  }

  /** True if a rebase/merge/cherry-pick was left half-done. */
  async isInterrupted(): Promise<boolean> {
    return (await this.unfinished()) !== null;
  }

  /** Files git left with two versions mixed together ("<<<<<<<" markers, unmerged in the index). */
  private unmergedFiles(): Promise<string[]> {
    return this.fileList("list files with a conflict", ["diff", "--name-only", "--diff-filter=U", "-z"]);
  }

  /**
   * Cancel any half-finished operation, keeping edits made since (see `safeAbort`), then sort
   * out files where unsaved edits clashed with teammates' changes (see `keepMixedVersions`).
   */
  async repair(): Promise<RepairResult> {
    let repaired = false;
    let backup: string | null = null;
    // Usually one; a few rounds in case git was left in more than one state.
    for (let round = 0; round < 4; round++) {
      const op = await this.unfinished();
      if (!op) break;
      const r = await this.safeAbort(op.abort);
      backup ??= r.backup;
      if (r.result.code !== 0) throw failure(op.action, r.result);
      repaired = true;
    }
    const copies = (await this.isInterrupted()) ? [] : await this.keepMixedVersions();
    return { repaired: repaired || copies.length > 0, backup, copies };
  }

  /**
   * Cancel a half-done rebase/merge (`abort`). Git's cancel puts files back as they were before
   * it started, which would throw away edits made since: the user kept working after a sync was
   * cut off, or Obsidian saved a note during the sync. Those files are copied to the vault's
   * .trash first and put back afterwards, unless git's cancel itself gave them other edits back
   * (its autostash): then the copy in .trash is the only other version kept.
   */
  private async safeAbort(abort: string[]): Promise<{ result: GitResult; backup: string | null }> {
    // Edited in the working tree; files git left mixed are its own work, not the user's.
    const mixed = new Set(await this.unmergedFiles());
    const edited = (await this.fileList("list your edits", ["diff", "--name-only", "--no-renames", "-z"])).filter(
      (p) => !mixed.has(p)
    );
    const backup = await this.backup(edited);
    const result = await this.run(abort, LFS_TIMEOUT);
    if (backup && result.code === 0) {
      const differ = (await this.hasRef("HEAD"))
        ? new Set(await this.fileList("compare your edits", ["diff", "--name-only", "--no-renames", "-z", "HEAD"]))
        : new Set<string>();
      for (const p of edited) {
        const copy = this.vaultPath(`${backup}/${p}`);
        if (differ.has(p) || !existsSync(copy)) continue;
        await mkdir(dirname(this.vaultPath(p)), { recursive: true });
        await copyFile(copy, this.vaultPath(p));
      }
    }
    return { result, backup };
  }

  /**
   * Copy these files (the ones that exist) to `.trash/git-sync backup <date>/`, keeping their
   * folders. Returns that folder (vault-relative), or null when there was nothing to copy.
   */
  private async backup(paths: string[]): Promise<string | null> {
    const files = paths.filter((p) => statSync(this.vaultPath(p), { throwIfNoEntry: false })?.isFile());
    if (!files.length) return null;
    await this.ensureIgnored(BACKUP_DIR);
    const dir = `${BACKUP_DIR}/git-sync backup ${stamp()}`;
    for (const p of files) {
      const to = this.vaultPath(`${dir}/${p}`);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(this.vaultPath(p), to);
    }
    return dir;
  }

  /** Make git ignore this vault folder, through the local `.git/info/exclude` (never shared). */
  private async ensureIgnored(dir: string): Promise<void> {
    const probe = await this.run(["check-ignore", "-q", "--no-index", "--", `${dir}/backup`]);
    if (probe.code === 0) return;
    const exclude = resolve(
      this.cwd,
      (await this.must("set up the backup folder", ["rev-parse", "--git-path", "info/exclude"])).trim()
    );
    await mkdir(dirname(exclude), { recursive: true });
    await appendFile(exclude, `\n/${dir}/\n`);
  }

  /**
   * After git re-applied unsaved edits over teammates' changes and they clashed (autostash), the
   * files are left with both mixed together and the edits wait in git's stash. Like "Keep both"
   * in conflict mode: the file becomes the teammates' version and the user's is kept next to it
   * as "(my unsynced version)". Returns those copies.
   */
  private async keepMixedVersions(): Promise<string[]> {
    const mixed = await this.unmergedFiles();
    if (!mixed.length) return [];
    const top = await this.run(["stash", "list", "-1", "--format=%gs"]);
    if (top.stdout.trim() !== "autostash") {
      throw new GitSyncError(
        `These files have two versions mixed together and can't be repaired automatically: ${mixed.join(", ")}. ` +
          "Ask a teammate for help.",
        top.stderr
      );
    }
    const inHead = async (p: string) => (await this.run(["cat-file", "-e", `HEAD:${p}`])).code === 0;
    const copies: string[] = [];
    for (const p of mixed) {
      if ((await this.run(["cat-file", "-e", `stash@{0}:${p}`])).code === 0) {
        // Through git, so Git LFS files come back as real files, not pointers.
        await this.must("get your version back", ["checkout", "stash@{0}", "--", p], LFS_TIMEOUT);
        const copy = versionCopyPath(p, "my unsynced version", (c) => existsSync(this.vaultPath(c)));
        await rename(this.vaultPath(p), this.vaultPath(copy));
        copies.push(copy);
      }
      if (await inHead(p)) {
        await this.must("get teammates' version back", ["checkout", "HEAD", "--", p], LFS_TIMEOUT);
      } else {
        await this.must("get teammates' version back", ["rm", "-q", "--cached", "--ignore-unmatch", "--", p]);
        rmSync(this.vaultPath(p), { force: true });
      }
    }
    // Every edit in the stash is back on disk now (the clashing ones as copies).
    await this.must("tidy up", ["stash", "drop", "-q"]);
    return copies;
  }

  /**
   * Throw away local edits to one file: back to the last commit, or deleted if it's new.
   * Local only; nothing is sent anywhere.
   */
  async discard(change: FileChange): Promise<void> {
    if (change.kind === "conflicted") {
      throw new GitSyncError("This file has a conflict; it can't be discarded from here.");
    }
    if (await this.isInterrupted()) {
      throw new GitSyncError("A previous git operation is unfinished. Run “Git sync: repair unfinished sync” first.");
    }
    const hasHead = await this.hasRef("HEAD");
    for (const p of [change.path, ...(change.from ? [change.from] : [])]) {
      const inHead = hasHead && (await this.run(["cat-file", "-e", `HEAD:${p}`])).code === 0;
      if (inHead) {
        await this.must(
          "discard your changes",
          ["restore", "--source=HEAD", "--staged", "--worktree", "--", p],
          LFS_TIMEOUT
        );
      } else {
        await this.must("discard the new file", ["rm", "-q", "--cached", "--ignore-unmatch", "--", p]);
        rmSync(this.vaultPath(p), { force: true });
      }
    }
  }

  /** Absolute path of a vault-relative path; refuses anything outside the vault. */
  private vaultPath(p: string): string {
    const abs = resolve(this.cwd, p);
    if (!abs.startsWith(resolve(this.cwd) + "/") && !abs.startsWith(resolve(this.cwd) + "\\")) {
      throw new GitSyncError(`Refusing to touch a file outside the vault: ${p}`);
    }
    return abs;
  }

  // ---------------------------------------------------------------- state

  async changes(): Promise<FileChange[]> {
    const out = await this.must("read the list of changed files", [
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all"
    ]);
    return parsePorcelainZ(out);
  }

  /** Ahead/behind relative to the last fetched origin/main (no network). */
  async aheadBehind(): Promise<{ ahead: number; behind: number }> {
    if (!(await this.hasRef("HEAD"))) return { ahead: 0, behind: 0 };
    if (!(await this.hasRef(UPSTREAM))) {
      const n = await this.must("count your saved changes", ["rev-list", "--count", "HEAD"]);
      return { ahead: Number(n.trim()) || 0, behind: 0 };
    }
    const out = await this.must("compare with teammates' changes", [
      "rev-list",
      "--left-right",
      "--count",
      `HEAD...${UPSTREAM}`
    ]);
    const [ahead, behind] = out.trim().split(/\s+/).map(Number);
    return { ahead: ahead || 0, behind: behind || 0 };
  }

  async state(): Promise<RepoState> {
    const [changes, ab, unpushed, incoming, interrupted] = await Promise.all([
      this.changes(),
      this.aheadBehind(),
      this.unpushedFiles(),
      this.incomingFiles(),
      this.isInterrupted()
    ]);
    return {
      changes,
      ...ab,
      unpushed: [...unpushed].sort(),
      incoming: [...incoming].sort(),
      needsRepair: interrupted || changes.some((c) => c.kind === "conflicted")
    };
  }

  /** Files in commits that exist locally but not on origin/main. */
  private async unpushedFiles(): Promise<Set<string>> {
    if (!(await this.hasRef("HEAD"))) return new Set();
    const args = (await this.hasRef(UPSTREAM))
      ? ["diff", "--name-only", "--no-renames", "-z", `${UPSTREAM}...HEAD`]
      : ["ls-tree", "-r", "--name-only", "-z", "HEAD"];
    const out = await this.must("list unpushed files", args);
    return new Set(out.split("\0").filter(Boolean));
  }

  /**
   * Size on disk of these files (vault-relative; missing ones and folders skipped) and whether
   * git stores them with LFS. LFS is only looked up for files over `lfsAbove` bytes.
   */
  async sizes(paths: string[], lfsAbove = 0): Promise<SizedFile[]> {
    const out: SizedFile[] = [];
    for (const p of new Set(paths)) {
      try {
        const st = await stat(resolve(this.cwd, p));
        if (st.isFile()) out.push({ path: p, size: st.size, lfs: false });
      } catch {
        // Deleted or unreadable: nothing to upload.
      }
    }
    const check = out.filter((f) => f.size > lfsAbove);
    if (check.length) {
      const lfs = await this.lfsPaths(check.map((f) => f.path));
      for (const f of check) f.lfs = lfs.has(f.path);
    }
    return out;
  }

  async fetch(): Promise<void> {
    await this.must("download teammates' changes", ["fetch", "--prune", REMOTE], NETWORK_TIMEOUT);
  }

  /** Files touched on the remote since our common ancestor. */
  private async incomingFiles(): Promise<Set<string>> {
    if (!(await this.hasRef(UPSTREAM)) || !(await this.hasRef("HEAD"))) return new Set();
    const out = await this.must("compare with teammates' changes", [
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      `HEAD...${UPSTREAM}`
    ]);
    return new Set(out.split("\0").filter(Boolean));
  }

  /** Uncommitted local files that teammates also changed (we refuse to auto-merge those). */
  private async overlapping(exclude: Set<string> = new Set()): Promise<string[]> {
    const incoming = await this.incomingFiles();
    if (incoming.size === 0) return [];
    const local = await this.changes();
    const touched = new Set<string>();
    for (const c of local) {
      if (exclude.has(c.path)) continue;
      touched.add(c.path);
      if (c.from) touched.add(c.from);
    }
    return [...touched].filter((p) => incoming.has(p)).sort();
  }

  // ---------------------------------------------------------------- conflicts

  /** True when this git can find conflicts without touching anything (git 2.38+). */
  async canDetectConflicts(): Promise<boolean> {
    if (this.mergeTreeOk === null) {
      const r = await this.run(["--version"]);
      this.mergeTreeOk = r.code === 0 && supportsMergeTree(r.stdout);
    }
    return this.mergeTreeOk;
  }

  /**
   * Files that clash between HEAD and origin/main, computed in memory (`git merge-tree`):
   * nothing on disk or in the repo changes. [] when they combine cleanly; null when there's
   * nothing to combine or this git is too old to tell.
   */
  async detectConflicts(): Promise<ConflictedFile[] | null> {
    if (!(await this.hasRef(UPSTREAM)) || !(await this.hasRef("HEAD"))) return null;
    if (!(await this.canDetectConflicts())) return null;
    const r = await this.run(["merge-tree", "--write-tree", "-z", "HEAD", UPSTREAM]);
    if (r.code === 0) return [];
    if (r.code !== 1) throw failure("compare your changes with teammates' changes", r);
    const grouped = groupStages(parseMergeTree(r.stdout));
    if (grouped.length === 0) return [];
    const lfs = await this.lfsPaths(grouped.map((f) => f.path));
    const files: ConflictedFile[] = [];
    for (const f of grouped) {
      const who = await this.run(["log", "-1", "--format=%an", `HEAD..${UPSTREAM}`, "--", f.path]);
      files.push({ ...f, kind: conflictKind(f.path, lfs.has(f.path)), teammate: who.stdout.trim() });
    }
    return files;
  }

  /** Content of one version of a file (text files; for showing them side by side). */
  async readBlob(oid: string): Promise<string> {
    return this.must("read a version of the file", ["cat-file", "blob", oid]);
  }

  /**
   * The two combined versions of a text file for the line-by-line view (see text-merge.ts).
   * Null when one side deleted the file or git can't merge it as text.
   */
  async textVersions(f: Pick<ConflictedFile, "base" | "ours" | "theirs">): Promise<TextVersions | null> {
    if (!f.ours || !f.theirs) return null;
    const [base, mine, theirs] = await Promise.all([
      f.base ? this.readBlob(f.base) : Promise.resolve(""),
      this.readBlob(f.ours),
      this.readBlob(f.theirs)
    ]);
    return mergeTexts((args) => this.run(args), base, mine, theirs);
  }

  /** Which of these paths git stores with LFS (`.gitattributes`). */
  private async lfsPaths(paths: string[]): Promise<Set<string>> {
    const lfs = new Set<string>();
    if (!paths.length) return lfs;
    // `-z` output: path NUL attribute NUL value NUL, repeated.
    // Failing loudly: guessing "not LFS" would treat pictures as text when combining versions.
    const out = await this.must(
      "check which files use Git LFS",
      ["check-attr", "--stdin", "-z", "filter"],
      undefined,
      nulList(paths)
    );
    const parts = out.split("\0");
    for (let i = 0; i + 2 < parts.length; i += 3) if (parts[i + 2] === "lfs") lfs.add(parts[i]!);
    return lfs;
  }

  /**
   * Last step of conflict resolution: save edits made meanwhile, check the conflicts again
   * (a teammate may have pushed, or files changed after a choice was made), then combine with
   * a merge commit and push. `decide` gets the conflicts as they are now and returns a choice
   * for every file, or null if some file needs another look (nothing is done then: returns
   * null). `onCombined` runs once the combined commit exists (or no conflict is left), before
   * pushing. Any failure while combining is cancelled cleanly.
   */
  async finishConflicts(
    message: string,
    decide: (files: ConflictedFile[]) => Map<string, Resolution> | null,
    onCombined: () => void
  ): Promise<OpResult | null> {
    await this.preflight();
    await this.checkAuthor();
    await this.fetch();
    await this.commit(message);
    const files = await this.detectConflicts();
    if (!files || files.length === 0) {
      // Nothing clashes any more (e.g. a teammate undid their change): an ordinary sync.
      onCombined();
      const pulled = await this.integrate();
      const pushed = await this.pushWithRetry();
      return { pulled, pushed, summary: syncSummary(pulled, pushed) };
    }
    const choices = decide(files);
    if (!choices) return null;
    const { behind } = await this.aheadBehind();
    await this.combine(files, choices);
    onCombined();
    const pushed = await this.pushWithRetry();
    return {
      pulled: behind,
      pushed,
      summary: pushed
        ? "Combined your changes with your teammates' and pushed."
        : "Combined with your teammates' changes."
    };
  }

  /** `git merge` origin/main, write each choice, commit. Cancelled cleanly on any failure. */
  private async combine(files: ConflictedFile[], choices: Map<string, Resolution>): Promise<void> {
    const r = await this.run(["merge", "--no-ff", "--no-commit", UPSTREAM], LFS_TIMEOUT);
    /** "(Ada's version)" copies written by Keep both: removed again if combining fails. */
    const copies: string[] = [];
    try {
      if (r.code !== 0 && !(await this.exists("MERGE_HEAD"))) {
        throw failure("combine with teammates' changes", r);
      }
      for (const f of files) {
        const choice = choices.get(f.path);
        if (!choice) throw new GitSyncError(`No choice was made for ${f.path}.`);
        await this.applyResolution(f, choice, copies);
      }
      const left = await this.unmergedFiles();
      if (left.length) {
        throw new GitSyncError(
          `Couldn't combine: ${left.join(", ")} still ${left.length === 1 ? "has" : "have"} a conflict.`
        );
      }
      await this.must("save the combined version", ["commit", "--no-edit", "-m", COMBINE_MESSAGE], LFS_TIMEOUT);
    } catch (e) {
      await this.cancelMerge();
      for (const copy of copies) rmSync(this.vaultPath(copy), { force: true });
      throw e;
    }
  }

  private async applyResolution(f: ConflictedFile, res: Resolution, copies: string[]): Promise<void> {
    const keep = async (side: "ours" | "theirs") => {
      if (!f[side]) {
        await this.must("delete the file", ["rm", "-q", "-f", "--ignore-unmatch", "--", f.path]);
        return;
      }
      // Through git, so Git LFS files come back as real files, not pointers.
      await this.must("pick a version", ["checkout", `--${side}`, "--", f.path], LFS_TIMEOUT);
      await this.must("pick a version", ["add", "--", f.path], LFS_TIMEOUT);
    };
    switch (res.pick) {
      case "ours":
      case "theirs":
        return keep(res.pick);
      case "both": {
        if (!f.ours || !f.theirs) throw new GitSyncError(`Both versions of ${f.path} can't be kept: one was deleted.`);
        const copy = copyPathFor(f.path, f.teammate, (p) => existsSync(this.vaultPath(p)));
        await this.must("pick a version", ["checkout", "--theirs", "--", f.path], LFS_TIMEOUT);
        await mkdir(dirname(this.vaultPath(copy)), { recursive: true });
        copies.push(copy);
        await rename(this.vaultPath(f.path), this.vaultPath(copy));
        await this.must("pick a version", ["checkout", "--ours", "--", f.path], LFS_TIMEOUT);
        await this.must("pick a version", ["add", "--", f.path, copy], LFS_TIMEOUT);
        return;
      }
      case "custom": {
        const abs = this.vaultPath(f.path);
        await mkdir(dirname(abs), { recursive: true });
        await writeFile(abs, res.content, "utf8");
        await this.must("save the combined file", ["add", "--", f.path], LFS_TIMEOUT);
        return;
      }
    }
  }

  /** Abort a merge we started (keeping edits made meanwhile); refuse to leave it half-done. */
  private async cancelMerge(): Promise<void> {
    if (!(await this.exists("MERGE_HEAD"))) return;
    const { result } = await this.safeAbort(["merge", "--abort"]);
    if (result.code !== 0) await this.run(["reset", "--merge"], LFS_TIMEOUT);
  }

  // ---------------------------------------------------------------- integrate

  /**
   * Bring in teammates' changes. Conflicts are found first without touching anything
   * (ConflictsFound: the resolver takes over). Otherwise local commits are rebased onto
   * origin/main, or merged when they contain a merge commit (from a resolved conflict: a
   * rebase would replay and lose it). On any failure the operation is cancelled so the repo
   * is never left half-done; the conflicted files are reported.
   */
  private async integrate(): Promise<number> {
    if (!(await this.hasRef(UPSTREAM))) return 0;
    const { behind } = await this.aheadBehind();
    if (behind === 0) return 0;
    if (!(await this.hasRef("HEAD"))) {
      // Fresh clone of an empty-then-populated remote: just adopt it.
      await this.must("download teammates' changes", ["reset", "--keep", UPSTREAM], LFS_TIMEOUT);
      return behind;
    }
    const conflicts = await this.detectConflicts();
    if (conflicts && conflicts.length) throw new ConflictsFound(conflicts);
    const merges = await this.run(["rev-list", "--merges", "--count", `${UPSTREAM}..HEAD`]);
    if (Number(merges.stdout.trim()) > 0) {
      const m = await this.run(["merge", "--no-edit", "-m", COMBINE_MESSAGE, UPSTREAM], LFS_TIMEOUT);
      if (m.code !== 0) {
        await this.cancelMerge();
        throw failure("combine with teammates' changes (cancelled cleanly, nothing lost)", m);
      }
      return behind;
    }
    const r = await this.run(["rebase", "--autostash", UPSTREAM], LFS_TIMEOUT);
    if (r.code === 0) {
      if (/Applying autostash resulted in conflicts/i.test(r.stdout + r.stderr)) {
        throw new GitSyncError(
          "Teammates' changes were downloaded, but your unsaved edits clash with them. Nothing is lost. " +
            "Run the command “Git sync: repair unfinished sync”: it keeps both versions.",
          r.stdout + r.stderr
        );
      }
      return behind;
    }
    const conflicted = await this.unmergedFiles();
    const { result: abort } = await this.safeAbort(["rebase", "--abort"]);
    if (abort.code !== 0 && (await this.isInterrupted())) {
      throw new GitSyncError(
        "Merging with teammates' changes failed, and git couldn't cancel cleanly. " +
          "Run “Git sync: repair unfinished sync”, or ask a teammate for help.",
        r.stderr + "\n" + abort.stderr
      );
    }
    if (conflicted.length > 0) {
      const old = (await this.canDetectConflicts())
        ? ""
        : " To choose between the versions here in Obsidian, update git to version 2.38 or newer (https://git-scm.com).";
      throw new GitSyncError(
        `Your changes and a teammate's changes touch the same lines in: ${conflicted.join(", ")}. ` +
          "Nothing was lost: your changes are saved locally and the sync was cancelled cleanly." +
          old,
        r.stdout + r.stderr,
        conflicted
      );
    }
    throw failure("merge with teammates' changes (cancelled cleanly, nothing lost)", r);
  }

  /** Push, retrying when a teammate pushed in the meantime. */
  private async pushWithRetry(): Promise<number> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { ahead } = await this.aheadBehind();
      if (ahead === 0) return 0;
      const r = await this.run(["push", REMOTE, `HEAD:refs/heads/${BRANCH}`], NETWORK_TIMEOUT);
      if (r.code === 0) {
        await this.run(["fetch", REMOTE, BRANCH], NETWORK_TIMEOUT); // refresh origin/main
        return ahead;
      }
      if (/\[rejected\]|non-fast-forward|fetch first/i.test(r.stderr)) {
        await this.fetch();
        await this.integrate();
        continue;
      }
      throw failure("upload your changes", r);
    }
    throw new GitSyncError("Couldn't upload: teammates kept pushing at the same time. Please try again.");
  }

  private async commit(message: string, paths?: string[]): Promise<boolean> {
    await this.checkAuthor();
    await this.refuseTooBig(paths);
    const msg = message.trim() || "edits";
    if (paths) {
      const spec = pathspec(paths);
      await this.must("prepare the file", ["add", "-A", ...spec.args], LFS_TIMEOUT, spec.input);
      if (!(await this.hasStaged(paths))) return false;
      await this.must("save your changes", ["commit", "-m", msg, "--only", ...spec.args], LFS_TIMEOUT, spec.input);
    } else {
      await this.must("prepare your changes", ["add", "-A"], LFS_TIMEOUT);
      const staged = await this.run(["diff", "--cached", "--quiet"]);
      if (staged.code === 0) return false;
      await this.must("save your changes", ["commit", "-m", msg], LFS_TIMEOUT);
    }
    return true;
  }

  /**
   * Stops before saving files over the size limit (only these paths, or all changes). Once
   * saved, a file stays in the history: deleting it later wouldn't unblock the upload. Moving
   * the file out of the vault is left to the user.
   */
  private async refuseTooBig(paths?: string[]): Promise<void> {
    const inPaths = (p: string) => !paths || paths.some((q) => p === q || p.startsWith(`${q.replace(/\/$/, "")}/`));
    const changed = (await this.changes()).filter((c) => c.kind !== "deleted" && inPaths(c.path)).map((c) => c.path);
    const big = (await this.sizes(changed, Infinity)).filter((f) => f.size > TOO_BIG_BYTES);
    if (!big.length) return;
    const limit = formatSize(TOO_BIG_BYTES);
    const one = big.length === 1;
    const list = big.map((f) => `${f.path} (${formatSize(f.size)})`).join(", ");
    throw new GitSyncError(
      `${one ? "This file is" : "These files are"} too big to share (the limit is ${limit}): ${list}. ` +
        `Nothing was synced. Move ${one ? "it" : "them"} out of the vault or delete ${one ? "it" : "them"}, then sync again.`
    );
  }

  /** Whether any of these paths (files or folders) has staged changes. */
  private async hasStaged(paths: string[]): Promise<boolean> {
    const out = await this.must("prepare the file", ["diff", "--cached", "--name-only", "--no-renames", "-z"]);
    const staged = out.split("\0").filter(Boolean);
    return paths.some((p) => staged.some((s) => s === p || s.startsWith(`${p.replace(/\/$/, "")}/`)));
  }

  // ---------------------------------------------------------------- user actions

  /** Get teammates' changes only: fetch + rebase onto origin/main, keeping uncommitted edits. */
  async pull(): Promise<OpResult> {
    await this.preflight();
    await this.checkAuthor(); // rebase and autostash create commits
    await this.fetch();
    const overlap = await this.overlapping();
    if (overlap.length > 0) {
      throw new GitSyncError(
        `Teammates changed files you are also editing: ${overlap.join(", ")}. ` +
          "Use Sync instead: it saves your changes first, then git combines both versions.",
        "",
        overlap
      );
    }
    const pulled = await this.integrate();
    return {
      pulled,
      pushed: 0,
      summary: pulled ? `Got ${plural(pulled, "new change")} from teammates.` : "Already up to date."
    };
  }

  /** The one big button: commit everything (if anything changed), pull, push. */
  async syncAll(message: string): Promise<OpResult> {
    await this.preflight();
    await this.checkAuthor();
    await this.fetch();
    await this.commit(message);
    const pulled = await this.integrate();
    const pushed = await this.pushWithRetry();
    return { pulled, pushed, summary: syncSummary(pulled, pushed) };
  }

  /** Per-page push: commit only `filePath` (vault-relative), integrate, push. */
  async pushFile(filePath: string, message: string): Promise<OpResult> {
    return this.pushFiles([filePath], message);
  }

  /** Commit only these files (new, changed or deleted), get teammates' changes, push. */
  async pushFiles(paths: string[], message: string): Promise<OpResult> {
    await this.preflight();
    await this.fetch();
    // Other uncommitted files stay uncommitted; they must not clash with incoming changes.
    const overlap = await this.overlapping(new Set(paths));
    if (overlap.length > 0) {
      throw new GitSyncError(
        `Teammates changed other files you are also editing: ${overlap.join(", ")}. ` +
          "Use Sync instead so git can combine both versions.",
        "",
        overlap
      );
    }
    const committed = await this.commit(message, paths);
    const { ahead } = await this.aheadBehind();
    const what = paths.length === 1 ? paths[0]!.split("/").pop() : `${paths.length} files`;
    if (!committed && ahead === 0) {
      return {
        pulled: 0,
        pushed: 0,
        summary: `${paths.length === 1 ? "This file has" : "These files have"} no changes to push.`
      };
    }
    const pulled = await this.integrate();
    const pushed = await this.pushWithRetry();
    return { pulled, pushed, summary: `Pushed ${what}.` };
  }
}

/** A failed git command in plain language; a command killed for taking too long gets its own message. */
function failure(action: string, r: GitResult): GitSyncError {
  if (r.code === 124) {
    return new GitSyncError(
      `Couldn't ${action}: it took too long (big files on a slow connection?). Try again.`,
      r.stderr || r.stdout
    );
  }
  return explainGitFailure(action, r.stderr || r.stdout);
}

/** "2026-12-04 14-03-09": local time, safe in file names on every system. */
function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/** Paths as git reads them from standard input with `-z`/`--pathspec-file-nul`. */
function nulList(paths: string[]): string {
  return paths.map((p) => `${p}\0`).join("");
}

/**
 * Command lines have a length limit (about 32,000 characters on Windows): beyond this, paths
 * go through standard input instead. Short lists stay on the command line, which works with
 * every git (`--pathspec-from-file` needs git 2.26+).
 */
const MAX_PATHS_ON_COMMAND_LINE = 8000;

function pathspec(paths: string[]): { args: string[]; input?: string } {
  const length = paths.reduce((n, p) => n + p.length + 1, 0);
  if (length <= MAX_PATHS_ON_COMMAND_LINE) return { args: ["--", ...paths] };
  return { args: ["--pathspec-from-file=-", "--pathspec-file-nul"], input: nulList(paths) };
}

function syncSummary(pulled: number, pushed: number): string {
  const parts: string[] = [];
  if (pushed) parts.push(`pushed ${plural(pushed, "change")}`);
  if (pulled) parts.push(`got ${plural(pulled, "change")} from teammates`);
  return parts.length ? `Synced: ${parts.join(", ")}.` : "Everything is already in sync.";
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
