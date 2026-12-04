import { execFileSync, execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type GitRead, History, NOT_A_REPO, type Store } from "../src/history";

const DAY = 24 * 3600_000;
const NOW = Date.UTC(2026, 11, 2, 12);
const WIN = { budget: 1000, minDays: 7, maxDays: 180 };

let dir = "";

function git(args: string[], at?: number) {
  const date = at ? `${Math.floor(at / 1000)} +0000` : undefined;
  execFileSync("git", args, {
    cwd: dir,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Ada",
      GIT_AUTHOR_EMAIL: "ada@x.io",
      GIT_COMMITTER_NAME: "Ada",
      GIT_COMMITTER_EMAIL: "ada@x.io",
      ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {})
    }
  });
}

function write(file: string, text: string) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), text);
}

function commitAt(at: number, files: Record<string, string>, message = "change") {
  for (const [f, t] of Object.entries(files)) write(f, t);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", message], at);
}

const read: GitRead = (args) =>
  new Promise((resolve) => {
    // The ceiling keeps git from finding a repository above the test folder.
    const env = { ...process.env, LC_ALL: "C", GIT_CEILING_DIRECTORIES: path.dirname(dir) };
    execFile("git", args, { cwd: dir, env }, (error, stdout, stderr) => {
      const code = error
        ? typeof (error as { code?: unknown }).code === "number"
          ? (error as { code: number }).code
          : 1
        : 0;
      resolve({ code, stdout: String(stdout), stderr: String(stderr) });
    });
  });

function memoryStore(): Store & { cache: string | null; local: Record<string, unknown> } {
  const s = {
    cache: null as string | null,
    local: {} as Record<string, unknown>,
    readCache: async () => s.cache,
    writeCache: async (d: string) => {
      s.cache = d;
    },
    load: <T>(k: string, fallback: T) => (k in s.local ? (s.local[k] as T) : fallback),
    save: (k: string, v: unknown) => {
      s.local[k] = v;
    }
  };
  return s;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "odd-activity-"));
  git(["init", "-q", "-b", "main"]);
  git(["config", "commit.gpgsign", "false"]);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("History", () => {
  it("loads the window, reads plugin versions, and tracks what's new", async () => {
    commitAt(NOW - 300 * DAY, { "old.md": "x" });
    commitAt(NOW - 3 * DAY, { "a.md": "a", ".obsidian/team-plugins.json": '{"odd-table":"0.1.0"}' });
    commitAt(NOW - 2 * DAY, { ".obsidian/team-plugins.json": '{"odd-table":"0.2.0"}' });

    const store = memoryStore();
    const h = new History(read, store, () => NOW);
    await h.refresh(WIN);
    // The 300-day-old commit is outside the 180-day maximum.
    expect(h.commits).toHaveLength(2);
    const [bump, first] = h.commits;
    expect(h.versionsOf(bump!.hash)).toEqual([{ id: "odd-table", from: "0.1.0", to: "0.2.0" }]);
    expect(h.versionsOf(first!.hash)).toEqual([{ id: "odd-table", to: "0.1.0" }]);
    // First run: everything so far counts as seen.
    expect(h.batchOf(bump!.hash)).toBe(0);

    // A teammate's commit arrives: new.
    commitAt(NOW - DAY, { "b.md": "b" });
    await h.refresh(WIN);
    const newest = h.commits[0]!;
    expect(h.commits).toHaveLength(3);
    expect(h.batchOf(newest.hash)).toBe("new");

    // A fresh History reads the saved cache and the seen point.
    const again = new History(read, store, () => NOW);
    await again.refresh(WIN);
    expect(again.batchOf(newest.hash)).toBe("new");
    await again.markAllSeen([{ id: "t1", messages: [1, 2] }]);
    expect(again.batchOf(newest.hash)).toBe(1);
    expect(again.seenMessages("t1")).toBe(2);

    await again.refresh(WIN);
    expect(again.batchOf(newest.hash)).toBe(1);
  });

  it("starts over when the history was rewritten", async () => {
    commitAt(NOW - 2 * DAY, { "a.md": "a" });
    const store = memoryStore();
    const h = new History(read, store, () => NOW);
    await h.refresh(WIN);
    git(["commit", "-q", "--amend", "-m", "rewritten"], NOW - DAY);
    await h.refresh(WIN);
    expect(h.commits).toHaveLength(1);
    expect(h.commits[0]!.subject).toBe("rewritten");
  });

  it("copes with a vault without commits", async () => {
    const h = new History(read, memoryStore(), () => NOW);
    await h.refresh(WIN);
    expect(h.commits).toEqual([]);
  });

  it("says plainly when the vault isn't a git repository (not an empty feed)", async () => {
    rmSync(path.join(dir, ".git"), { recursive: true, force: true });
    const h = new History(read, memoryStore(), () => NOW);
    await expect(h.refresh(WIN)).rejects.toThrow(NOT_A_REPO);
  });
});
