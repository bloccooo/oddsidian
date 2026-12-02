// Conflict resolution against real git: a bare "server" and two clones (Alice and Bob).
// Bob always ends up in conflict mode; the session is the same class the plugin uses.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type ConflictedFile, ConflictsFound } from "../src/git/conflicts";
import { COMBINE_MESSAGE, GitRepo } from "../src/git/repo";
import { ConflictSession } from "../src/resolve/session";

const tmpRoot = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "odd-git-conflicts-"));

beforeAll(() => {
  const emptyConfig = path.join(tmpRoot, "gitconfig");
  fs.writeFileSync(emptyConfig, "[user]\n\tuseConfigOnly = true\n");
  process.env.GIT_CONFIG_GLOBAL = emptyConfig;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
});

afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

let n = 0;
let remote: string;
let alice: GitRepo;
let bob: GitRepo;
let session: ConflictSession;

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: process.env });
}
function write(repo: GitRepo, file: string, content: string | Buffer) {
  const p = path.join(repo.cwd, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}
function read(repo: GitRepo, file: string) {
  return fs.readFileSync(path.join(repo.cwd, file), "utf8");
}
function exists(repo: GitRepo, file: string) {
  return fs.existsSync(path.join(repo.cwd, file));
}
function onServer(file: string) {
  return git(remote, "show", `main:${file}`);
}
const head = (repo: GitRepo) => git(repo.cwd, "rev-parse", "HEAD").trim();

beforeEach(() => {
  const base = path.join(tmpRoot, `case-${n++}`);
  fs.mkdirSync(base);
  remote = path.join(base, "remote.git");
  git(base, "init", "--bare", "-q", "-b", "main", remote);
  const seed = path.join(base, "seed");
  git(base, "clone", "-q", remote, seed);
  fs.writeFileSync(path.join(seed, "note.md"), "line 1\nline 2\nline 3\n");
  fs.writeFileSync(path.join(seed, "pic.png"), Buffer.from([0x89, 0x50, 0, 1]));
  git(seed, "add", "-A");
  git(seed, "-c", "user.name=Seed", "-c", "user.email=s@e", "commit", "-q", "-m", "init");
  git(seed, "push", "-q", "origin", "main");
  for (const who of ["alice", "bob"]) git(base, "clone", "-q", remote, path.join(base, who));
  const make = (dir: string, name: string) =>
    new GitRepo({ cwd: dir, author: () => ({ name, email: `${name.toLowerCase()}@example.com` }) });
  alice = make(path.join(base, "alice"), "Alice");
  bob = make(path.join(base, "bob"), "Bob");
  let saved: unknown = null;
  session = new ConflictSession({ load: () => saved, save: (d) => (saved = d) });
});

/** Alice changes line 2 and pushes; Bob changes it too and syncs: conflict mode. */
async function clash(
  file = "note.md",
  mine = "line 1\nline 2 (bob)\nline 3\n",
  theirs = "line 1\nline 2 (alice)\nline 3\n"
) {
  write(alice, file, theirs);
  await alice.syncAll("alice edits");
  write(bob, file, mine);
  return enterConflictMode();
}

async function enterConflictMode(): Promise<ConflictedFile[]> {
  const err = await bob.syncAll("bob edits").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConflictsFound);
  const files = (err as ConflictsFound).files;
  session.start(files);
  return files;
}

/** What the plugin's Finish button does. */
function finish() {
  return bob.finishConflicts(
    "edits",
    (files) => session.reconcile(files),
    () => session.end()
  );
}

describe("finding conflicts", () => {
  it("finds them before touching anything", async () => {
    const before = git(bob.cwd, "rev-parse", "HEAD");
    const files = await clash();
    expect(files).toEqual([expect.objectContaining({ path: "note.md", kind: "text", teammate: "Alice" })]);
    const f = files[0]!;
    expect(f.base && f.ours && f.theirs).toBeTruthy();
    expect(await bob.isInterrupted()).toBe(false);
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(git(bob.cwd, "log", "-1", "--format=%s").trim()).toBe("bob edits"); // saved locally
    expect(git(bob.cwd, "rev-parse", "HEAD^")).toBe(before);
    expect(await bob.readBlob(f.theirs!)).toBe("line 1\nline 2 (alice)\nline 3\n");
  });

  it("other changes still combine as usual (no conflict mode)", async () => {
    write(alice, "note.md", "line 1 (alice)\nline 2\nline 3\n");
    await alice.syncAll("edits");
    write(bob, "note.md", "line 1\nline 2\nline 3 (bob)\n");
    await bob.syncAll("edits");
    expect(read(bob, "note.md")).toBe("line 1 (alice)\nline 2\nline 3 (bob)\n");
  });
});

describe("per-file choices", () => {
  it("keep mine: pushed with a combine commit, teammates get it", async () => {
    write(alice, "other.md", "alice's other file");
    await clash();
    session.choose("note.md", { pick: "ours" });
    const r = await finish();
    expect(r?.pushed).toBeGreaterThan(0);
    expect(session.active).toBe(false);
    expect(onServer("note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(read(bob, "other.md")).toBe("alice's other file"); // the rest of Alice's changes came in
    expect(git(bob.cwd, "log", "-1", "--format=%s").trim()).toBe(COMBINE_MESSAGE);
    expect(git(bob.cwd, "log", "-1", "--format=%P").trim().split(" ")).toHaveLength(2); // a merge
    expect(await bob.isInterrupted()).toBe(false);
    const st = await bob.state();
    expect([st.changes.length, st.ahead]).toEqual([0, 0]);
    await alice.pull();
    expect(read(alice, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
  });

  it("keep theirs", async () => {
    await clash();
    session.choose("note.md", { pick: "theirs" });
    await finish();
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (alice)\nline 3\n");
    expect(onServer("note.md")).toBe("line 1\nline 2 (alice)\nline 3\n");
  });

  it("custom content (seam for the line-by-line view)", async () => {
    await clash();
    session.choose("note.md", { pick: "custom", content: "line 1\nline 2 (both)\nline 3\n" });
    await finish();
    expect(onServer("note.md")).toBe("line 1\nline 2 (both)\nline 3\n");
  });

  it("line by line: the combined result (with both sides' other changes) is pushed", async () => {
    const base = "title\n\nintro\n\nbody\n\nend\n";
    // Alice: changes the body and the end. Bob: changes the body and the title.
    write(alice, "note.md", base);
    await alice.syncAll("setup");
    await bob.pull();
    write(alice, "note.md", "title\n\nintro\n\nbody (alice)\n\nend (alice)\n");
    await alice.syncAll("alice edits");
    write(bob, "note.md", "title (bob)\n\nintro\n\nbody (bob)\n\nend\n");
    const [f] = await enterConflictMode();
    const v = (await bob.textVersions(f!))!;
    expect(v.clashes).toBe(1);
    // What the editor starts with, and the teammate's side: same except the clash.
    expect(v.mine).toBe("title (bob)\n\nintro\n\nbody (bob)\n\nend (alice)\n");
    expect(v.theirs).toBe("title (bob)\n\nintro\n\nbody (alice)\n\nend (alice)\n");
    // "Keep both" on the clash, then "Use this version".
    const result = "title (bob)\n\nintro\n\nbody (bob)\nbody (alice)\n\nend (alice)\n";
    session.setDraft("note.md", result);
    session.choose("note.md", { pick: "custom", content: result });
    await finish();
    expect(onServer("note.md")).toBe(result);
    await alice.pull();
    expect(read(alice, "note.md")).toBe(result);
  });

  it("a teammate deleted the file I changed: delete it, or keep it", async () => {
    fs.rmSync(path.join(alice.cwd, "note.md"));
    await alice.syncAll("delete");
    write(bob, "note.md", "bob's edit\n");
    const [f] = await enterConflictMode();
    expect(f).toMatchObject({ path: "note.md", theirs: null });
    session.choose("note.md", { pick: "theirs" }); // = delete it, as Alice did
    await finish();
    expect(exists(bob, "note.md")).toBe(false);
    expect(() => onServer("note.md")).toThrow();
  });

  it("I deleted a file a teammate changed: keep their version", async () => {
    write(alice, "note.md", "alice's edit\n");
    await alice.syncAll("edit");
    fs.rmSync(path.join(bob.cwd, "note.md"));
    const [f] = await enterConflictMode();
    expect(f).toMatchObject({ path: "note.md", ours: null });
    session.choose("note.md", { pick: "theirs" });
    await finish();
    expect(read(bob, "note.md")).toBe("alice's edit\n");
  });

  it("binary file, keep both: theirs saved next to mine", async () => {
    write(alice, "pic.png", Buffer.from([0x89, 0x50, 0, 2]));
    await alice.syncAll("edits");
    write(bob, "pic.png", Buffer.from([0x89, 0x50, 0, 3]));
    const [f] = await enterConflictMode();
    expect(f).toMatchObject({ path: "pic.png", kind: "binary" });
    session.choose("pic.png", { pick: "both" });
    await finish();
    expect([...fs.readFileSync(path.join(bob.cwd, "pic.png"))]).toEqual([0x89, 0x50, 0, 3]);
    expect([...fs.readFileSync(path.join(bob.cwd, "pic (Alice's version).png"))]).toEqual([0x89, 0x50, 0, 2]);
    await alice.pull();
    expect(exists(alice, "pic (Alice's version).png")).toBe(true);
  });
});

describe("things changing during resolution", () => {
  it("a teammate pushes the same file again: asked again, then it works", async () => {
    await clash();
    session.choose("note.md", { pick: "ours" });
    write(alice, "note.md", "line 1\nline 2 (alice again)\nline 3\n");
    await alice.syncAll("again");
    expect(await finish()).toBeNull();
    expect(session.file("note.md")).toMatchObject({ choice: null, recheck: "teammate" });
    session.choose("note.md", { pick: "theirs" });
    await finish();
    expect(onServer("note.md")).toBe("line 1\nline 2 (alice again)\nline 3\n");
  });

  it("a teammate pushes another file meanwhile: choices kept, their file comes in", async () => {
    await clash();
    session.choose("note.md", { pick: "ours" });
    write(alice, "elsewhere.md", "x");
    await alice.syncAll("other");
    expect(await finish()).not.toBeNull();
    expect(read(bob, "elsewhere.md")).toBe("x");
  });

  it("I edit a file after choosing: asked again, my edit is what 'mine' means", async () => {
    await clash();
    session.choose("note.md", { pick: "theirs" });
    write(bob, "note.md", "line 1\nline 2 (bob, later)\nline 3\n");
    expect(await finish()).toBeNull();
    expect(session.file("note.md")).toMatchObject({ choice: null, recheck: "you" });
    expect(await bob.isInterrupted()).toBe(false);
    session.choose("note.md", { pick: "ours" });
    await finish();
    expect(onServer("note.md")).toBe("line 1\nline 2 (bob, later)\nline 3\n");
  });

  it("the conflict went away (teammate undid it): finish is an ordinary sync", async () => {
    await clash();
    session.choose("note.md", { pick: "ours" });
    write(alice, "note.md", "line 1\nline 2\nline 3\n");
    await alice.syncAll("undo");
    const r = await finish();
    expect(r?.pushed).toBeGreaterThan(0);
    expect(session.active).toBe(false);
    expect(onServer("note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
  });
});

describe("leaving safely", () => {
  it("cancel leaves the repo exactly as it was", async () => {
    await clash();
    const before = [head(bob), git(bob.cwd, "status", "--porcelain")];
    session.choose("note.md", { pick: "theirs" });
    session.end(); // Cancel everything
    expect([head(bob), git(bob.cwd, "status", "--porcelain")]).toEqual(before);
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(await bob.isInterrupted()).toBe(false);
  });

  it("a failure while combining is cancelled cleanly", async () => {
    await clash();
    session.choose("note.md", { pick: "theirs" });
    // Refuse the combine commit only.
    const hook = path.join(bob.cwd, ".git", "hooks", "commit-msg");
    fs.writeFileSync(hook, `#!/bin/sh\ngrep -q "Combine" "$1" && exit 1\nexit 0\n`, { mode: 0o755 });
    const before = head(bob);
    await expect(finish()).rejects.toThrow(/save the combined version/);
    expect(await bob.isInterrupted()).toBe(false);
    expect(head(bob)).toBe(before);
    expect(read(bob, "note.md")).toBe("line 1\nline 2 (bob)\nline 3\n"); // no conflict markers
    expect(session.active).toBe(true); // choices kept to try again
    fs.rmSync(hook);
    await finish();
    expect(onServer("note.md")).toBe("line 1\nline 2 (alice)\nline 3\n");
  });

  it("combined but couldn't push: the next sync merges (never replays the combine)", async () => {
    await clash();
    session.choose("note.md", { pick: "ours" });
    git(bob.cwd, "config", "remote.origin.pushurl", path.join(tmpRoot, "nowhere.git"));
    await expect(finish()).rejects.toThrow();
    expect(session.active).toBe(false); // resolved locally
    git(bob.cwd, "config", "--unset", "remote.origin.pushurl");
    write(alice, "later.md", "later");
    await alice.syncAll("later");
    await bob.syncAll("edits");
    expect(onServer("note.md")).toBe("line 1\nline 2 (bob)\nline 3\n");
    expect(onServer("later.md")).toBe("later");
  });
});

describe("queued pushes", () => {
  it("after Cancel, a queued push is saved locally (the conflict is still there)", async () => {
    await clash();
    session.end();
    write(bob, "share.md", "shared");
    await expect(bob.pushFiles(["share.md"], "Share")).rejects.toBeInstanceOf(ConflictsFound);
    expect(git(bob.cwd, "log", "-1", "--format=%s").trim()).toBe("Share");
    expect(await bob.isInterrupted()).toBe(false);
  });

  it("after Finish, a queued push goes through", async () => {
    await clash();
    session.choose("note.md", { pick: "ours" });
    await finish();
    write(bob, "share.md", "shared");
    const r = await bob.pushFiles(["share.md"], "Share");
    expect(r.pushed).toBe(1);
    expect(onServer("share.md")).toBe("shared");
  });
});
