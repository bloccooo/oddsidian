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
      /root of its git repository/
    );
  });

  it("refuses when git is missing", async () => {
    const broken = new GitRepo({ cwd: alice.cwd, gitBinary: "/nonexistent/git" });
    await expect(broken.preflight()).rejects.toThrow(/Git isn't installed/);
  });

  it("refuses to push without an author identity", async () => {
    const anon = new GitRepo({ cwd: alice.cwd });
    write(anon, "x.md", "x");
    await expect(anon.pushAll("edits")).rejects.toThrow(/name and email/);
  });

  it("refuses to sync without an author identity", async () => {
    await expect(new GitRepo({ cwd: alice.cwd }).sync()).rejects.toThrow(/name and email/);
  });
});

describe("push and sync", () => {
  it("push all from Alice, sync in Bob", async () => {
    write(alice, "new/idea.md", "hello");
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    const r = await alice.pushAll("edits");
    expect(r.pushed).toBe(1);
    expect((await alice.state()).changes).toEqual([]);

    const s = await bob.sync();
    expect(s.pulled).toBe(1);
    expect(read(bob, "new/idea.md")).toBe("hello");
    expect(git(bob.cwd, "log", "-1", "--format=%an %s").trim()).toBe("Alice edits");
  });

  it("sync keeps Bob's uncommitted edits to other files", async () => {
    write(alice, "a.md", "from alice");
    await alice.pushAll("edits");
    write(bob, "b.md", "bob draft");
    await bob.sync();
    expect(read(bob, "a.md")).toBe("from alice");
    expect(read(bob, "b.md")).toBe("bob draft");
    expect((await bob.state()).changes.map((c) => c.path)).toEqual(["b.md"]);
  });

  it("sync refuses when a teammate changed a file Bob is editing", async () => {
    write(alice, "note.md", "line 1 (alice)\nline 2\nline 3\n");
    await alice.pushAll("edits");
    write(bob, "note.md", "line 1\nline 2\nline 3 (bob)\n");
    await expect(bob.sync()).rejects.toThrow(/also editing: note\.md/);
    expect(read(bob, "note.md")).toContain("(bob)"); // untouched
  });

  it("push all auto-merges edits to different lines of the same file", async () => {
    write(alice, "note.md", "line 1 (alice)\nline 2\nline 3\n");
    await alice.pushAll("edits");
    write(bob, "note.md", "line 1\nline 2\nline 3 (bob)\n");
    await bob.pushAll("edits");
    expect(read(bob, "note.md")).toBe("line 1 (alice)\nline 2\nline 3 (bob)\n");
    await alice.sync();
    expect(read(alice, "note.md")).toBe("line 1 (alice)\nline 2\nline 3 (bob)\n");
  });

  it("a real conflict is aborted cleanly and nothing is lost", async () => {
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    await alice.pushAll("edits");
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");

    const err = await bob.pushAll("bob edits").catch((e: unknown) => e);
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
    await alice.pushAll("edits");
    write(bob, "draft.md", "draft");
    write(bob, "ship.md", "ready");
    await bob.pushFile("ship.md", "edits");
    expect(read(bob, "a.md")).toBe("alice");
    expect(read(bob, "draft.md")).toBe("draft");
    await alice.sync();
    expect(read(alice, "ship.md")).toBe("ready");
  });

  it("nothing to push is a no-op", async () => {
    const r = await alice.pushAll("edits");
    expect(r.summary).toMatch(/Nothing to push/);
  });

  it("push lands on top of a teammate's newer commits", async () => {
    write(alice, "a.md", "a");
    await alice.pushAll("edits");
    // Bob has not synced; his push must rebase onto Alice's commit first.
    write(bob, "b.md", "b");
    const r = await bob.pushAll("edits");
    expect(r.pushed).toBe(1);
    expect(git(remote, "log", "--format=%an", "main").trim().split("\n").slice(0, 2)).toEqual(["Bob", "Alice"]);
  });
});

describe("repair", () => {
  it("aborts a rebase left over from outside the plugin", async () => {
    write(alice, "note.md", "line 1\nline 2 (alice)\nline 3\n");
    await alice.pushAll("edits");
    write(bob, "note.md", "line 1\nline 2 (bob)\nline 3\n");
    git(bob.cwd, "-c", "user.name=Bob", "-c", "user.email=b@e", "commit", "-qam", "bob");
    git(bob.cwd, "fetch", "-q");
    try {
      git(bob.cwd, "rebase", "origin/main");
    } catch {
      // expected conflict
    }
    expect(await bob.isInterrupted()).toBe(true);
    await expect(bob.sync()).rejects.toThrow(/unfinished/);
    expect(await bob.repair()).toBe(true);
    expect(await bob.isInterrupted()).toBe(false);
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
  });
});
