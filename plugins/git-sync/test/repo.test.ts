// Integration tests against real git repositories: one bare "server" and two clones
// (Alice and Bob), exercising the same flows teammates use from Obsidian.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GitSyncError } from "../src/git/errors";
import { GitRepo } from "../src/git/repo";

const tmpRoot = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "odd-git-sync-"));

beforeAll(() => {
  // Isolate from the developer's global git config (signing, hooks, aliases…).
  const emptyConfig = path.join(tmpRoot, "gitconfig");
  // useConfigOnly: never guess an identity from the hostname (macOS does, CI Linux does not).
  fs.writeFileSync(emptyConfig, "[user]\n\tuseConfigOnly = true\n");
  process.env.GIT_CONFIG_GLOBAL = emptyConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

let n = 0;
let remote: string;
let alice: GitRepo;
let bob: GitRepo;

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: process.env });
}

function write(repo: GitRepo, file: string, content: string) {
  const p = path.join(repo.cwd, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

function read(repo: GitRepo, file: string) {
  return fs.readFileSync(path.join(repo.cwd, file), "utf8");
}

function makeRepo(dir: string, name: string) {
  return new GitRepo({ cwd: dir, author: () => ({ name, email: `${name.toLowerCase()}@example.com` }) });
}

beforeEach(() => {
  const base = path.join(tmpRoot, `case-${n++}`);
  fs.mkdirSync(base);
  remote = path.join(base, "remote.git");
  git(base, "init", "--bare", "-q", "-b", "main", remote);
  // Seed the remote with an initial commit.
  const seed = path.join(base, "seed");
  git(base, "clone", "-q", remote, seed);
  fs.writeFileSync(path.join(seed, "note.md"), "line 1\nline 2\nline 3\n");
  git(seed, "add", "-A");
  git(seed, "-c", "user.name=Seed", "-c", "user.email=s@e", "commit", "-q", "-m", "init");
  git(seed, "push", "-q", "origin", "main");
  for (const who of ["alice", "bob"]) git(base, "clone", "-q", remote, path.join(base, who));
  alice = makeRepo(path.join(base, "alice"), "Alice");
  bob = makeRepo(path.join(base, "bob"), "Bob");
});

describe("preflight", () => {
  it("passes on a healthy clone and enables LFS locally", async () => {
    await alice.preflight();
    expect(git(alice.cwd, "config", "--get", "filter.lfs.process").trim()).toContain("git-lfs");
  });

  it("refuses when not on main", async () => {
    git(alice.cwd, "checkout", "-q", "-b", "feature");
    await expect(alice.preflight()).rejects.toThrow(/instead of “main”/);
  });

  it("refuses when the vault is a subfolder of the repo", async () => {
    fs.mkdirSync(path.join(alice.cwd, "sub"));
    await expect(makeRepo(path.join(alice.cwd, "sub"), "Alice").preflight()).rejects.toThrow(
      /bigger folder than this vault/
    );
  });

  it("refuses when git is missing", async () => {
    const broken = new GitRepo({ cwd: alice.cwd, gitBinary: "/nonexistent/git" });
    await expect(broken.preflight()).rejects.toThrow(/Git isn't installed/);
  });

  it("refuses to push without an author identity", async () => {
    const anon = new GitRepo({ cwd: alice.cwd });
    write(anon, "x.md", "x");
    await expect(anon.syncAll("edits")).rejects.toThrow(/name and email/);
  });

  it("refuses to pull without an author identity", async () => {
    await expect(new GitRepo({ cwd: alice.cwd }).pull()).rejects.toThrow(/name and email/);
  });
});

describe("push and sync", () => {
  it("sync from Alice, pull in Bob", async () => {
    write(alice, "new/idea.md", "hello");
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    const r = await alice.syncAll("edits");
    expect(r.pushed).toBe(1);
    expect((await alice.state()).changes).toEqual([]);

    const s = await bob.pull();
    expect(s.pulled).toBe(1);
    expect(read(bob, "new/idea.md")).toBe("hello");
    expect(git(bob.cwd, "log", "-1", "--format=%an %s").trim()).toBe("Alice edits");
  });

  it("pull keeps Bob's uncommitted edits to other files", async () => {
    write(alice, "a.md", "from alice");
    await alice.syncAll("edits");
    write(bob, "b.md", "bob draft");
    await bob.pull();
    expect(read(bob, "a.md")).toBe("from alice");
    expect(read(bob, "b.md")).toBe("bob draft");
    expect((await bob.state()).changes.map((c) => c.path)).toEqual(["b.md"]);
  });

  it("pull refuses when a teammate changed a file Bob is editing", async () => {
    write(alice, "note.md", "line 1 (alice)\nline 2\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2\nline 3 (bob)\n");
    await expect(bob.pull()).rejects.toThrow(/also editing: note\.md/);
    expect(read(bob, "note.md")).toContain("(bob)"); // untouched
  });

  it("sync auto-merges edits to different lines of the same file", async () => {
    write(alice, "note.md", "line 1 (alice)\nline 2\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2\nline 3 (bob)\n");
    await bob.syncAll("edits");
    expect(read(bob, "note.md")).toBe("line 1 (alice)\nline 2\nline 3 (bob)\n");
    await alice.pull();
    expect(read(alice, "note.md")).toBe("line 1 (alice)\nline 2\nline 3 (bob)\n");
  });

  it("a real conflict is aborted cleanly and nothing is lost", async () => {
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");

    const err = await bob.syncAll("bob edits").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitSyncError);
    expect((err as GitSyncError).conflictedFiles).toEqual(["note.md"]);

    expect(await bob.isInterrupted()).toBe(false); // never half-rebased
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(git(bob.cwd, "log", "-1", "--format=%s").trim()).toBe("bob edits"); // committed locally
    expect((await bob.state()).ahead).toBe(1);
  });

  it("push file commits only that file", async () => {
    write(bob, "keep-local.md", "draft");
    write(bob, "ship.md", "ready");
    const r = await bob.pushFile("ship.md", "ship it");
    expect(r.pushed).toBe(1);
    expect(git(bob.cwd, "show", "--name-only", "--format=", "HEAD").trim()).toBe("ship.md");
    expect((await bob.state()).changes.map((c) => c.path)).toEqual(["keep-local.md"]);
  });

  it("push file integrates teammates' changes while other edits stay uncommitted", async () => {
    write(alice, "a.md", "alice");
    await alice.syncAll("edits");
    write(bob, "draft.md", "draft");
    write(bob, "ship.md", "ready");
    await bob.pushFile("ship.md", "edits");
    expect(read(bob, "a.md")).toBe("alice");
    expect(read(bob, "draft.md")).toBe("draft");
    await alice.pull();
    expect(read(alice, "ship.md")).toBe("ready");
  });

  it("sync with nothing to do is a no-op", async () => {
    const r = await alice.syncAll("edits");
    expect(r.summary).toMatch(/already in sync/);
  });

  it("push lands on top of a teammate's newer commits", async () => {
    write(alice, "a.md", "a");
    await alice.syncAll("edits");
    // Bob has not synced; his push must rebase onto Alice's commit first.
    write(bob, "b.md", "b");
    const r = await bob.syncAll("edits");
    expect(r.pushed).toBe(1);
    expect(git(remote, "log", "--format=%an", "main").trim().split("\n").slice(0, 2)).toEqual(["Bob", "Alice"]);
  });
});

describe("state", () => {
  it("reports unpushed and incoming files", async () => {
    write(alice, "a.md", "alice");
    await alice.syncAll("edits");
    // Bob commits locally without pushing, then fetches Alice's change.
    write(bob, "b.md", "bob");
    git(bob.cwd, "add", "-A");
    git(bob.cwd, "-c", "user.name=Bob", "-c", "user.email=b@e", "commit", "-qm", "local");
    git(bob.cwd, "fetch", "-q");
    const s = await bob.state();
    expect(s.unpushed).toEqual(["b.md"]);
    expect(s.incoming).toEqual(["a.md"]);
    expect(s.ahead).toBe(1);
    expect(s.behind).toBe(1);
  });
});

describe("long path lists", () => {
  it("pushes more files than fit on a command line", async () => {
    // ~300 paths of ~60 characters: over the limit, so they go to git through standard input.
    const paths = Array.from({ length: 300 }, (_, i) => `a-folder-with-a-rather-long-name/file-number-${i}.md`);
    for (const p of paths) write(alice, p, p);
    write(alice, "not-pushed.md", "stays local");
    const r = await alice.pushFiles(paths, "many files");
    expect(r.pushed).toBe(1);
    const pushed = git(remote, "ls-tree", "-r", "--name-only", "main").trim().split("\n");
    expect(pushed.filter((p) => p.startsWith("a-folder-with"))).toHaveLength(300);
    expect(pushed).not.toContain("not-pushed.md");
    // And a file list check with LFS lookups over standard input too.
    const sizes = await alice.sizes(paths, 0);
    expect(sizes).toHaveLength(300);
    expect(sizes.every((f) => !f.lfs)).toBe(true);
  });
});

describe("one git command at a time", () => {
  it("a background fetch and status refreshes don't break a sync running at the same time", async () => {
    write(alice, "a.md", "alice");
    await alice.syncAll("edits");
    write(bob, "b.md", "bob");
    // What the plugin can fire together: the timer's fetch, refreshes from file events, the Sync button.
    const results = await Promise.allSettled([
      bob.fetch(),
      bob.state(),
      bob.syncAll("edits"),
      bob.state(),
      bob.fetch(),
      bob.runReadOnly(["log", "-1", "--format=%an"])
    ]);
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    expect(git(remote, "log", "--format=%an", "main").trim().split("\n").slice(0, 2)).toEqual(["Bob", "Alice"]);
    expect(fs.existsSync(path.join(bob.cwd, ".git", "index.lock"))).toBe(false);
  });
});

describe("discard", () => {
  it("restores a modified file and deletes a new one", async () => {
    write(bob, "note.md", "scribbles");
    write(bob, "new/draft.md", "draft");
    const changes = await bob.changes();
    for (const c of changes) await bob.discard(c);
    expect(read(bob, "note.md")).toBe("line 1\nline 2\nline 3\n");
    expect(fs.existsSync(path.join(bob.cwd, "new/draft.md"))).toBe(false);
    expect(await bob.changes()).toEqual([]);
  });

  it("brings back a deleted file", async () => {
    fs.rmSync(path.join(bob.cwd, "note.md"));
    const [c] = await bob.changes();
    expect(c?.kind).toBe("deleted");
    await bob.discard(c!);
    expect(read(bob, "note.md")).toBe("line 1\nline 2\nline 3\n");
  });
});

describe("repair", () => {
  it("aborts a rebase left over from outside the plugin", async () => {
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");
    git(bob.cwd, "-c", "user.name=Bob", "-c", "user.email=b@e", "commit", "-qam", "bob");
    git(bob.cwd, "fetch", "-q");
    try {
      git(bob.cwd, "rebase", "origin/main");
    } catch {
      // expected conflict
    }
    expect(await bob.isInterrupted()).toBe(true);
    await expect(bob.pull()).rejects.toThrow(/cut off before it finished/);
    expect((await bob.repair()).repaired).toBe(true);
    expect(await bob.isInterrupted()).toBe(false);
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
  });

  it("keeps edits made after a sync was cut off, with a copy in .trash", async () => {
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");
    write(bob, "todo.md", "buy milk\n");
    git(bob.cwd, "add", "-A");
    git(bob.cwd, "-c", "user.name=Bob", "-c", "user.email=b@e", "commit", "-qm", "bob");
    git(bob.cwd, "fetch", "-q");
    try {
      git(bob.cwd, "rebase", "origin/main");
    } catch {
      // expected conflict: the sync stops halfway
    }
    expect((await bob.state()).needsRepair).toBe(true);
    write(bob, "todo.md", "buy milk\nand eggs\n"); // the user keeps working meanwhile
    const r = await bob.repair();
    expect(r.repaired).toBe(true);
    expect(read(bob, "todo.md")).toBe("buy milk\nand eggs\n");
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(r.backup).toMatch(/^\.trash\/git-sync backup /);
    expect(read(bob, `${r.backup}/todo.md`)).toBe("buy milk\nand eggs\n");
    expect(git(bob.cwd, "status", "--porcelain", "--untracked-files=all")).not.toContain(".trash");
    expect((await bob.state()).needsRepair).toBe(false);
  });

  it("unsaved edits that clashed with teammates' changes: sync refuses, repair keeps both versions", async () => {
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");
    git(bob.cwd, "fetch", "-q");
    try {
      git(bob.cwd, "-c", "user.name=Bob", "-c", "user.email=b@e", "rebase", "--autostash", "origin/main");
    } catch {
      // older gits exit non-zero here
    }
    expect(read(bob, "note.md")).toContain("<<<<<<<");
    expect((await bob.state()).needsRepair).toBe(true);
    await expect(bob.syncAll("edits")).rejects.toThrow(/mixed together in: note\.md/);
    const r = await bob.repair();
    expect(r.copies).toEqual(["note (my unsynced version).md"]);
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (alice)\nline 3\n");
    expect(read(bob, "note (my unsynced version).md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(git(bob.cwd, "stash", "list")).toBe("");
    expect((await bob.state()).needsRepair).toBe(false);
  });
});

describe("files over the size limit", () => {
  it("are refused before anything is saved, and the rest syncs once the file is gone", async () => {
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");
    write(bob, "film.mov", "");
    fs.truncateSync(path.join(bob.cwd, "film.mov"), 501 * 1024 * 1024); // sparse: nothing written
    const before = git(bob.cwd, "rev-parse", "HEAD");
    await expect(bob.syncAll("edits")).rejects.toThrow(/too big to share.*film\.mov \(501 MB\).*Nothing was synced/);
    expect(git(bob.cwd, "rev-parse", "HEAD")).toBe(before);
    await expect(bob.pushFile("film.mov", "film")).rejects.toThrow(/too big/);
    fs.rmSync(path.join(bob.cwd, "film.mov"));
    await bob.syncAll("edits");
    expect(git(remote, "show", "main:note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
  });
});

describe("sizes", () => {
  it("reports sizes, and LFS only for big files covered by .gitattributes", async () => {
    write(alice, ".gitattributes", "*.mov filter=lfs diff=lfs merge=lfs -text\n");
    write(alice, "small.mov", "x");
    // Sparse files: big on paper, nothing written to disk.
    write(alice, "big.mov", "");
    fs.truncateSync(path.join(alice.cwd, "big.mov"), 60 * 1024 * 1024);
    write(alice, "Art/big.bin", "");
    fs.truncateSync(path.join(alice.cwd, "Art/big.bin"), 60 * 1024 * 1024);
    const out = await alice.sizes(["small.mov", "big.mov", "Art/big.bin", "gone.md", "Art"], 1024);
    expect(out).toEqual([
      { path: "small.mov", size: 1, lfs: false },
      { path: "big.mov", size: 60 * 1024 * 1024, lfs: true },
      { path: "Art/big.bin", size: 60 * 1024 * 1024, lfs: false }
    ]);
  });
});
