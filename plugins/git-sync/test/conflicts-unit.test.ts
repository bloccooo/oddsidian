import { describe, expect, it, vi } from "vitest";
import {
  type ConflictedFile,
  conflictKind,
  copyPathFor,
  groupStages,
  parseMergeTree,
  supportsMergeTree,
  teammatesLabel,
  versionCopyPath
} from "../src/git/conflicts";
import { choiceSummary, explain, options } from "../src/resolve/labels";
import { ConflictSession, PushQueue, type SessionData } from "../src/resolve/session";

describe("merge-tree parsing", () => {
  // Real `git merge-tree --write-tree -z` output (git 2.48), shortened oids.
  const out =
    "34de\x00" +
    "100644 e899 1\tb.bin\x00100644 70d7 2\tb.bin\x00100644 9de1 3\tb.bin\x00" +
    "100644 c1b0 1\td.md\x00100644 c7ad 2\td.md\x00" +
    "100644 13e7 2\tnew file.md\x00100644 718f 3\tnew file.md\x00" +
    "\x00" +
    "1\x00b.bin\x00CONFLICT (binary)\x00warning: Cannot merge binary files\n\x00";

  it("reads the stages and stops at the messages", () => {
    const entries = parseMergeTree(out);
    expect(entries).toHaveLength(7);
    expect(entries[0]).toEqual({ path: "b.bin", stage: 1, oid: "e899" });
  });

  it("groups them per file (null = missing on that side)", () => {
    expect(groupStages(parseMergeTree(out))).toEqual([
      { path: "b.bin", base: "e899", ours: "70d7", theirs: "9de1" },
      { path: "d.md", base: "c1b0", ours: "c7ad", theirs: null },
      { path: "new file.md", base: null, ours: "13e7", theirs: "718f" }
    ]);
  });
});

describe("helpers", () => {
  it("names the copy kept by Keep both", () => {
    const taken = new Set(["Notes/plan (Ada's version).md"]);
    expect(copyPathFor("Notes/plan.md", "Ada", () => false)).toBe("Notes/plan (Ada's version).md");
    expect(copyPathFor("Notes/plan.md", "Ada", (p) => taken.has(p))).toBe("Notes/plan (Ada's version 2).md");
    expect(copyPathFor("logo", "", () => false)).toBe("logo (teammate's version)");
    expect(versionCopyPath("a/b.md", "my unsynced version", () => false)).toBe("a/b (my unsynced version).md");
  });

  it("knows which git versions can find conflicts ahead", () => {
    expect(supportsMergeTree("git version 2.39.5 (Apple Git-154)")).toBe(true);
    expect(supportsMergeTree("git version 2.38.0")).toBe(true);
    expect(supportsMergeTree("git version 2.37.1")).toBe(false);
    expect(supportsMergeTree("git version 3.0.0")).toBe(true);
  });

  it("sorts files into kinds", () => {
    expect(conflictKind("a/b.md", false)).toBe("text");
    expect(conflictKind("board.canvas", false)).toBe("canvas");
    expect(conflictKind(".gitignore", false)).toBe("text");
    expect(conflictKind("pic.png", false)).toBe("binary");
    expect(conflictKind("notes.txt", true)).toBe("binary");
  });

  it("lists teammates in plain words", () => {
    expect(teammatesLabel([])).toBe("a teammate");
    expect(teammatesLabel([{ teammate: "Ada" }, { teammate: "Ada" }])).toBe("Ada");
    expect(teammatesLabel([{ teammate: "Ada" }, { teammate: "Ben" }, { teammate: "Cy" }])).toBe("Ada, Ben and Cy");
  });
});

const file = (path: string, v: Partial<ConflictedFile> = {}): ConflictedFile => ({
  path,
  base: "b",
  ours: "o",
  theirs: "t",
  kind: "text",
  teammate: "Ada",
  ...v
});

describe("labels", () => {
  it("explains deletions and offers keep/delete", () => {
    const f = file("x.md", { theirs: null });
    expect(explain(f)).toBe("Ada deleted this file, and you changed it.");
    expect(options(f).map((o) => o.label)).toEqual(["Keep the file", "Delete it"]);
    expect(choiceSummary({ ...f, choice: { pick: "theirs" } })).toBe("Deleting it");
  });

  it("offers mine / theirs / both when both changed", () => {
    expect(options(file("x.md")).map((o) => o.label)).toEqual(["Keep mine", "Keep Ada's", "Keep both"]);
  });
});

function memory(initial: unknown = null) {
  let saved: unknown = initial;
  return {
    load: () => saved,
    save: (d: SessionData | null) => {
      saved = d ? JSON.parse(JSON.stringify(d)) : null;
    },
    get saved() {
      return saved;
    }
  };
}

describe("ConflictSession", () => {
  it("is kept across restarts through its storage", () => {
    const store = memory();
    const a = new ConflictSession(store);
    a.start([file("x.md")]);
    a.choose("x.md", { pick: "ours" });
    const b = new ConflictSession(store);
    expect(b.active).toBe(true);
    expect(b.done).toBe(true);
    b.end();
    expect(store.saved).toBeNull();
    expect(new ConflictSession(store).active).toBe(false);
  });

  it("keeps choices for unchanged files and asks again for changed ones", () => {
    const s = new ConflictSession(memory());
    s.start([file("same.md"), file("mine.md"), file("theirs.md"), file("open.md")]);
    s.choose("same.md", { pick: "ours" });
    s.choose("mine.md", { pick: "ours" });
    s.choose("theirs.md", { pick: "both" });
    const r = s.reconcile([
      file("same.md"),
      file("mine.md", { ours: "o2" }),
      file("theirs.md", { theirs: "t2" }),
      file("open.md"),
      file("new.md")
    ]);
    expect(r).toBeNull();
    const by = Object.fromEntries(s.files.map((f) => [f.path, [f.choice?.pick ?? null, f.recheck ?? null]]));
    expect(by).toEqual({
      "same.md": ["ours", null],
      "mine.md": [null, "you"],
      "theirs.md": [null, "teammate"],
      "open.md": [null, null],
      "new.md": [null, "new"]
    });
  });

  it("returns every choice when all are made, dropping files no longer in conflict", () => {
    const s = new ConflictSession(memory());
    s.start([file("a.md"), file("gone.md")]);
    s.choose("a.md", { pick: "theirs" });
    expect(s.reconcile([file("a.md")])).toEqual(new Map([["a.md", { pick: "theirs" }]]));
    expect(s.paths).toEqual(["a.md"]);
  });

  it("notifies listeners on every change", () => {
    const s = new ConflictSession(memory());
    const fn = vi.fn();
    s.onChange(fn);
    s.start([file("a.md")]);
    s.choose("a.md", { pick: "ours" });
    s.end();
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe("PushQueue", () => {
  it("holds pushes and sends them in order, resolving each caller", async () => {
    const q = new PushQueue();
    const first = q.add(["a"], "one");
    const second = q.add(["b"], "two");
    expect(q.size).toBe(2);
    const ran: string[] = [];
    await q.drain(async (paths, msg) => {
      ran.push(`${paths.join()}:${msg}`);
      if (msg === "one") throw new Error("offline");
      return true;
    });
    expect(ran).toEqual(["a:one", "b:two"]);
    expect(await first).toBe(false);
    expect(await second).toBe(true);
    expect(q.size).toBe(0);
  });
});
