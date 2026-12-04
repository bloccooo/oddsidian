// Conflicts found *before* touching the repo (`git merge-tree`), and how a choice is written
// back. Pure helpers; the git calls live in GitRepo.
import { extensionOf, fileKind } from "@oddsidian/shared";
import { GitSyncError } from "./errors";

/**
 * How a conflicted file is shown in the resolver. Phase 1 offers per-file choices for all
 * kinds; "text" gets a line-by-line view and "canvas" a node-by-node merge later (HANDOFF §2).
 */
export type ConflictKind = "text" | "canvas" | "binary";

/** One conflicted file: the three versions as blob ids (null = the file doesn't exist there). */
export interface ConflictedFile {
  path: string;
  /** Common ancestor. */
  base: string | null;
  /** This computer's version (HEAD). */
  ours: string | null;
  /** The teammates' version (origin/main). */
  theirs: string | null;
  kind: ConflictKind;
  /** Name of the last teammate who changed it (for "Ada's version"). */
  teammate: string;
}

/**
 * What to keep. "ours"/"theirs" may mean deleting the file when that side deleted it.
 * "both" keeps ours at the path and theirs as a "(Ada's version)" copy next to it.
 * "custom" = content written by a resolver (line-by-line text, canvas merge: phases 2–3).
 */
export type Resolution = { pick: "ours" } | { pick: "theirs" } | { pick: "both" } | { pick: "custom"; content: string };

/** Thrown by sync/push when teammates' changes clash with ours. Nothing was touched. */
export class ConflictsFound extends GitSyncError {
  constructor(public readonly files: ConflictedFile[]) {
    super(
      `You and ${teammatesLabel(files)} changed the same ${files.length === 1 ? "file" : "files"}: ` +
        `${files.map((f) => f.path).join(", ")}. Choose which version to keep.`,
      "",
      files.map((f) => f.path)
    );
    this.name = "ConflictsFound";
  }
}

export interface StageEntry {
  path: string;
  stage: 1 | 2 | 3;
  oid: string;
}

/**
 * Parse `git merge-tree --write-tree -z` output: `<tree> NUL`, then `<mode> <oid> <stage> TAB
 * <path> NUL` per conflicted entry, an empty field, then informational messages (ignored).
 */
export function parseMergeTree(out: string): StageEntry[] {
  const fields = out.split("\0");
  const entries: StageEntry[] = [];
  for (let i = 1; i < fields.length; i++) {
    const f = fields[i]!;
    if (f === "") break;
    const m = /^(\d+) ([0-9a-f]+) ([123])\t(.*)$/s.exec(f);
    if (!m) continue;
    entries.push({ path: m[4]!, stage: Number(m[3]) as 1 | 2 | 3, oid: m[2]! });
  }
  return entries;
}

/** Group stage entries per path into base/ours/theirs. Paths missing on both sides are dropped. */
export function groupStages(entries: StageEntry[]): Pick<ConflictedFile, "path" | "base" | "ours" | "theirs">[] {
  const byPath = new Map<string, { path: string; base: string | null; ours: string | null; theirs: string | null }>();
  for (const e of entries) {
    const f = byPath.get(e.path) ?? { path: e.path, base: null, ours: null, theirs: null };
    if (e.stage === 1) f.base = e.oid;
    else if (e.stage === 2) f.ours = e.oid;
    else f.theirs = e.oid;
    byPath.set(e.path, f);
  }
  return [...byPath.values()].filter((f) => f.ours || f.theirs).sort((a, b) => a.path.localeCompare(b.path));
}

/** Kind by extension; files stored with Git LFS are always binary. */
export function conflictKind(path: string, lfs: boolean): ConflictKind {
  if (lfs) return "binary";
  const k = fileKind(path);
  if (k === "canvas") return "canvas";
  if (k === "markdown" || k === "text") return "text";
  // Dot-files like .gitignore have no extension: text.
  return extensionOf(path) === "" ? "text" : "binary";
}

/** `Notes/plan.md` → `Notes/plan (Ada's version).md`, numbered if that exists already. */
export function copyPathFor(path: string, teammate: string, exists: (p: string) => boolean): string {
  const who = teammate.trim() ? `${teammate.trim()}'s` : "teammate's";
  return versionCopyPath(path, `${who} version`, exists);
}

/** `Notes/plan.md` + "my unsynced version" → `Notes/plan (my unsynced version).md`, numbered if taken. */
export function versionCopyPath(path: string, label: string, exists: (p: string) => boolean): string {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1);
  const name = path.slice(slash + 1);
  const ext = extensionOf(path);
  const stem = ext ? name.slice(0, -(ext.length + 1)) : name;
  for (let i = 1; ; i++) {
    const candidate = `${dir}${stem} (${label}${i > 1 ? ` ${i}` : ""})${ext ? `.${ext}` : ""}`;
    if (!exists(candidate)) return candidate;
  }
}

/** "Ada", "Ada and Ben", "Ada, Ben and Cy", or "a teammate". */
export function teammatesLabel(files: readonly Pick<ConflictedFile, "teammate">[]): string {
  const names = [...new Set(files.map((f) => f.teammate.trim()).filter(Boolean))];
  if (names.length === 0) return "a teammate";
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Same three versions (so a choice made on them still applies). */
export function sameVersions(a: Pick<ConflictedFile, "base" | "ours" | "theirs">, b: typeof a): boolean {
  return a.base === b.base && a.ours === b.ours && a.theirs === b.theirs;
}

/** `git version 2.39.5 (Apple Git-154)` → true when ≥ 2.38 (needed for `merge-tree --write-tree`). */
export function supportsMergeTree(versionOutput: string): boolean {
  const m = /(\d+)\.(\d+)/.exec(versionOutput);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return major > 2 || (major === 2 && minor >= 38);
}
