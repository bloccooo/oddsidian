import type { CommentThreadInfo } from "@oddsidian/shared/comments";
import { describe, expect, it } from "vitest";
import type { Commit, FileChange } from "../src/log";
import {
  type CommentItem,
  type FilesItem,
  HOUR,
  type TimelineInput,
  type UpdateItem,
  buildTimeline,
  groupChanges,
  netChanges,
  shortList,
  windowStart
} from "../src/timeline";

// 2026-12-01 00:00 UTC; days are computed in UTC in these tests.
const T0 = Date.UTC(2026, 11, 1);
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

let n = 0;
function commit(at: number, files: FileChange[], email = "ada@x.io"): Commit {
  n++;
  return { hash: `c${String(n).padStart(6, "0")}`, at, email, name: email.split("@")[0]!, subject: "", files };
}
const edit = (path: string): FileChange => ({ status: "M", path });

function input(over: Partial<TimelineInput>): TimelineInput {
  return {
    commits: [],
    threads: [],
    authorOf: (c) => c.email,
    messageAuthor: (m) => m.authorId ?? m.author,
    isMine: (a) => a === "me@x.io",
    batchOf: () => 0,
    seenMessages: () => 0,
    versionsOf: () => undefined,
    since: 0,
    dayOf: utcDay,
    ...over
  };
}

describe("netChanges", () => {
  it("adds up a run of changes per file", () => {
    expect(
      netChanges([
        { status: "A", path: "new.md" },
        edit("new.md"),
        { status: "A", path: "temp.md" },
        { status: "D", path: "temp.md" },
        edit("a.md"),
        { status: "R", path: "b2.md", from: "b.md" },
        { status: "R", path: "b3.md", from: "b2.md" },
        { status: "R", path: "c2.md", from: "c.md" },
        { status: "D", path: "c2.md" },
        { status: "R", path: "back.md", from: "x.md" },
        { status: "R", path: "x.md", from: "back.md" }
      ])
    ).toEqual([
      { status: "M", path: "a.md" },
      { status: "R", path: "b3.md", from: "b.md" },
      { status: "D", path: "c.md" },
      { status: "A", path: "new.md" },
      { status: "M", path: "x.md" }
    ]);
  });
});

describe("groupChanges / shortList", () => {
  const pics = Array.from({ length: 12 }, (_, i) => ({ status: "A" as const, path: `Art/Concepts/p${i}.png` }));
  const changes = [
    ...pics,
    { status: "M" as const, path: "Combat.md" },
    { status: "M" as const, path: "Levels/Level 2.md" },
    { status: "R" as const, path: "Final Boss.md", from: "Boss.md" },
    { status: "R" as const, path: "Lore/Hero.md", from: "Hero.md" },
    { status: "D" as const, path: "a/x.txt" },
    { status: "D" as const, path: "b/y.md" },
    { status: "D" as const, path: "c/z.md" },
    { status: "D" as const, path: "d/w.md" }
  ];

  it("groups by kind: added, deleted, edited, renamed", () => {
    expect(groupChanges(changes).map((g) => [g.verb, g.changes.length])).toEqual([
      ["added", 12],
      ["deleted", 4],
      ["edited", 2],
      ["renamed", 2]
    ]);
  });

  it("names a few files and cuts long lists short", () => {
    const [added, deleted, edited, renamed] = groupChanges(changes);
    expect(shortList(added!.changes)).toEqual({ text: "p0.png, p1.png, p2.png and 9 other pictures", cut: true });
    expect(shortList(deleted!.changes)).toEqual({ text: "x.txt, y, z and 1 other note", cut: true });
    expect(shortList(edited!.changes)).toEqual({ text: "Combat and Level 2", cut: false });
    expect(shortList(renamed!.changes)).toEqual({ text: "Boss → Final Boss and Hero (moved to Lore)", cut: false });
    expect(shortList([...edited!.changes, { status: "M", path: "c.md" }])).toEqual({
      text: "Combat, Level 2 and c",
      cut: false
    });
  });
});

describe("windowStart", () => {
  const now = T0 + 200 * 24 * HOUR;
  it("shows everything of a quiet vault, up to the max", () => {
    const commits = [commit(now - 100 * 24 * HOUR, [edit("a.md")]), commit(now - 5 * 24 * HOUR, [edit("b.md")])];
    expect(windowStart(commits, now, 1000, 7, 180)).toBe(now - 180 * 24 * HOUR);
  });
  it("stops early in a busy vault, but never before 7 days", () => {
    const commits = Array.from({ length: 30 }, (_, d) =>
      commit(
        now - d * 24 * HOUR,
        Array.from({ length: 100 }, (_, i) => edit(`f${i}.md`))
      )
    );
    expect(windowStart(commits, now, 1000, 7, 180)).toBe(now - 9 * 24 * HOUR);
    expect(windowStart(commits, now, 100, 7, 180)).toBe(now - 7 * 24 * HOUR);
  });
});

describe("buildTimeline", () => {
  it("groups file changes into sessions (7 h gap, cut by day past 24 h and by seen batch)", () => {
    const night = T0 + 23 * HOUR; // 11pm → 4am is one session
    const a = commit(night, [edit("a.md")]);
    const b = commit(night + 5 * HOUR, [edit("b.md")]);
    const c = commit(night + 13 * HOUR, [edit("c.md")]); // 8 h later: new session
    const other = commit(night + HOUR, [edit("o.md")], "sam@x.io");
    const settings = commit(night + 2 * HOUR, [{ status: "M", path: ".obsidian/app.json" }]);
    const items = buildTimeline(input({ commits: [a, b, c, other, settings] }));
    const files = items.filter((i): i is FilesItem => i.kind === "files");
    expect(files.map((f) => [f.author, f.commits])).toEqual([
      ["ada@x.io", [c.hash]],
      ["ada@x.io", [a.hash, b.hash]],
      ["sam@x.io", [other.hash]]
    ]);
    expect(files[1]).toMatchObject({ start: a.at, at: b.at });
    // Newest first, by the session's last change.
    expect(items.map((i) => i.at)).toEqual([...items.map((i) => i.at)].sort((x, y) => y - x));
  });

  it("cuts a session running over a day into days", () => {
    const commits = Array.from({ length: 10 }, (_, i) => commit(T0 + 8 * HOUR + i * 5 * HOUR, [edit(`f${i}.md`)]));
    const files = buildTimeline(input({ commits })).filter((i) => i.kind === "files") as FilesItem[];
    expect(files.length).toBe(3);
    expect(files.map((f) => utcDay(f.at))).toEqual(["2026-12-03", "2026-12-02", "2026-12-01"]);
  });

  it("cuts sessions where things were seen, and marks the rest new (never your own)", () => {
    const a = commit(T0, [edit("a.md")]);
    const b = commit(T0 + HOUR, [edit("b.md")]);
    const c = commit(T0 + 2 * HOUR, [edit("c.md")]);
    const mine = commit(T0 + 3 * HOUR, [edit("m.md")], "me@x.io");
    const batches: Record<string, number | "new"> = { [a.hash]: 0, [b.hash]: 1, [c.hash]: "new", [mine.hash]: "new" };
    const files = buildTimeline(input({ commits: [a, b, c, mine], batchOf: (h) => batches[h] ?? 0 })) as FilesItem[];
    expect(files.map((f) => [f.commits.length, f.isNew])).toEqual([
      [1, false],
      [1, true],
      [1, false],
      [1, false]
    ]);
  });

  it("makes one update item per plugin/settings commit", () => {
    const lock = commit(T0, [{ status: "M", path: ".obsidian/team-plugins.json" }, edit(".obsidian/app.json")]);
    const ignored = commit(T0 + HOUR, [
      { status: "A", path: ".people/x.json" },
      { status: "A", path: ".shares/a.json" }
    ]);
    const items = buildTimeline(
      input({
        commits: [lock, ignored],
        versionsOf: (h) => (h === lock.hash ? [{ id: "odd-table", from: "0.1.0", to: "0.2.0" }] : undefined)
      })
    );
    expect(items).toHaveLength(1);
    expect(items[0] as UpdateItem).toMatchObject({
      kind: "update",
      pluginsChanged: true,
      plugins: [{ id: "odd-table", from: "0.1.0", to: "0.2.0" }],
      settings: ["editor, links & files"]
    });
  });

  it("groups comment messages into runs, cut where you'd seen them", () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    const thread: CommentThreadInfo = {
      id: "t1",
      path: "Lore/Hero.md",
      created: iso(T0),
      messages: [
        { author: "Ada", authorId: "ada", at: iso(T0), text: "first" },
        { author: "Sam", authorId: "sam", at: iso(T0 + HOUR), text: "reply" },
        { author: "Ada", authorId: "ada", at: iso(T0 + 2 * HOUR), text: "new one" },
        { author: "Ada", authorId: "ada", at: iso(T0 + 20 * HOUR), text: "much later" }
      ]
    };
    const items = buildTimeline(input({ threads: [thread], seenMessages: () => 2 })) as CommentItem[];
    expect(items.map((i) => [i.messages.map((m) => m.index), i.isNew, i.startsThread])).toEqual([
      [[3], true, false],
      [[2], true, false],
      [[0, 1], false, true]
    ]);
    expect(items[2]!.authors).toEqual(["ada", "sam"]);
  });

  it("leaves out messages that are pinned as mentions", () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    const thread: CommentThreadInfo = {
      id: "t1",
      path: "Lore/Hero.md",
      created: iso(T0),
      messages: [
        { author: "Ada", authorId: "ada", at: iso(T0), text: "first" },
        { author: "Ada", authorId: "ada", at: iso(T0 + HOUR), text: "<@sam> look" }
      ]
    };
    const items = buildTimeline(
      input({ threads: [thread], hideMessage: (id, index) => id === "t1" && index === 1 })
    ) as CommentItem[];
    expect(items.map((i) => i.messages.map((m) => m.text))).toEqual([["first"]]);
    const onlyMention = { ...thread, messages: thread.messages.slice(1) };
    expect(buildTimeline(input({ threads: [onlyMention], hideMessage: () => true }))).toEqual([]);
  });

  it("leaves out what's older than the window", () => {
    const old = commit(T0 - 10 * 24 * HOUR, [edit("a.md")]);
    const recent = commit(T0, [edit("b.md")]);
    expect(buildTimeline(input({ commits: [old, recent], since: T0 - 24 * HOUR }))).toHaveLength(1);
  });
});
