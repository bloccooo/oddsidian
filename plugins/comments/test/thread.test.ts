import { describe, expect, it } from "vitest";
import { type Adapter, ThreadStore } from "../src/store";
import {
  appendMarker,
  canvasNodeWithMarker,
  editCanvasNodeText,
  encodeMentions,
  findMarkers,
  isExpired,
  makeQuote,
  markerInsertion,
  mentionIds,
  middleEllipsis,
  mentionQuery,
  mentionsAsNames,
  newId,
  openMentions,
  parseThread,
  parseThreadPath,
  removeMarker,
  renamedPath,
  serializeThread,
  setChecked,
  sortForFile,
  splitMentions,
  stripMarkers,
  type Thread
} from "../src/thread";

const thread = (over: Partial<Thread> = {}): Thread => ({
  id: "abc123",
  path: "Lore/Hero.md",
  anchor: "marker",
  created: "2026-11-01T10:00:00.000Z",
  messages: [{ author: "Alex", at: "2026-11-01T10:00:00.000Z", text: "Is this right?" }],
  ...over
});

describe("thread files", () => {
  it("round-trips", () => {
    const t = thread({ quote: "the hero", node: "n1", resolved: { by: "Sam", at: "2026-11-02T00:00:00.000Z" } });
    expect(parseThread(serializeThread(t))).toEqual(t);
  });

  it("keeps Odd Identity ids next to the names", () => {
    const t = thread({
      messages: [{ author: "Alex", authorId: "alex-k3f9", at: "2026-11-01T10:00:00.000Z", text: "Hi" }],
      resolved: { by: "Sam", byId: "sam-0a1b", at: "2026-11-02T00:00:00.000Z" }
    });
    expect(parseThread(serializeThread(t))).toEqual(t);
    expect(serializeThread(thread())).not.toContain("authorId");
  });

  it("rejects broken files and fills gaps", () => {
    expect(parseThread("{nope")).toBeNull();
    expect(parseThread(JSON.stringify({ path: "a.md" }))).toBeNull();
    const t = parseThread(JSON.stringify({ path: "a.md", messages: [{ text: "hi" }, 3] }), "zzzz");
    expect(t).toEqual({
      id: "zzzz",
      path: "a.md",
      anchor: "file",
      created: "",
      messages: [{ author: "", at: "", text: "hi" }]
    });
  });

  it("parses thread paths", () => {
    expect(parseThreadPath(".comments/abc123.json")).toEqual({ id: "abc123", resolved: false });
    expect(parseThreadPath(".comments/archive/abc123.json")).toEqual({ id: "abc123", resolved: true });
    expect(parseThreadPath(".comments/notes.txt")).toBeNull();
    expect(parseThreadPath("other/abc123.json")).toBeNull();
  });

  it("makes ids that aren't taken", () => {
    let i = 0;
    const seq = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    const id = newId(
      (x) => x === "aaaaaa",
      () => seq[i++ % seq.length]!
    );
    expect(id).toBe("ssssss");
  });
});

describe("markers", () => {
  it("finds markers with UTF-16 offsets", () => {
    const text = "A hero [💬abc123] and [💬x9y8z7].";
    const ms = findMarkers(text);
    expect(ms.map((m) => m.id)).toEqual(["abc123", "x9y8z7"]);
    expect(text.slice(ms[0]!.from, ms[0]!.to)).toBe("[💬abc123]");
  });

  it("puts the marker after the selection, or at the end of the line", () => {
    const text = "The hero is tall.\nNext line";
    expect(markerInsertion(text, 4, 8, "id01")).toEqual({ at: 8, insert: " [💬id01]" });
    expect(markerInsertion(text, 2, 2, "id01")).toEqual({ at: 17, insert: " [💬id01]" });
    expect(markerInsertion("hero \n", 0, 6, "id01")).toEqual({ at: 4, insert: " [💬id01]" });
    expect(markerInsertion("", 0, 0, "id01")).toEqual({ at: 0, insert: "[💬id01]" });
  });

  it("removes a marker with its space", () => {
    expect(removeMarker("tall [💬abc123]. ok", "abc123")).toBe("tall. ok");
    expect(removeMarker("[💬abc123]x", "abc123")).toBe("x");
    expect(removeMarker("nothing", "abc123")).toBe("nothing");
  });

  it("appends to card text", () => {
    expect(appendMarker("Idea\n", "abcd")).toBe("Idea [💬abcd]");
    expect(appendMarker("", "abcd")).toBe("[💬abcd]");
  });

  it("makes short quotes without markers", () => {
    expect(stripMarkers("a [💬abcd] b")).toBe("a b");
    expect(makeQuote("  multi\n line [💬abcd] ")).toBe("multi line");
    expect(makeQuote("x".repeat(200), 10)).toBe(`${"x".repeat(9)}…`);
    expect(makeQuote(" ")).toBeUndefined();
  });
});

describe("canvas", () => {
  const canvas = JSON.stringify({
    nodes: [
      { id: "n1", type: "text", text: "Hi [💬abcd]" },
      { id: "n2", type: "file", file: "a.png" }
    ],
    edges: []
  });

  it("finds and edits the card holding a marker", () => {
    expect(canvasNodeWithMarker(canvas, "abcd")).toBe("n1");
    expect(canvasNodeWithMarker(canvas, "zzzz")).toBeNull();
    const out = editCanvasNodeText(canvas, "n1", (t) => removeMarker(t, "abcd"));
    expect(JSON.parse(out!).nodes[0].text).toBe("Hi");
    expect(editCanvasNodeText(canvas, "n2", (t) => t + "!")).toBeNull();
    expect(editCanvasNodeText("not json", "n1", (t) => t)).toBeNull();
  });
});

describe("housekeeping", () => {
  it("follows renames of files and folders", () => {
    expect(renamedPath("Lore/Hero.md", "Lore/Hero.md", "Lore/Hero2.md")).toBe("Lore/Hero2.md");
    expect(renamedPath("Lore/Hero.md", "Lore", "World")).toBe("World/Hero.md");
    expect(renamedPath("Lore2/Hero.md", "Lore", "World")).toBeNull();
  });

  it("expires resolved threads after a month", () => {
    const now = new Date("2026-12-15T00:00:00Z");
    expect(isExpired(thread(), now)).toBe(false);
    expect(isExpired(thread({ resolved: { by: "", at: "2026-11-01T00:00:00Z" } }), now)).toBe(true);
    expect(isExpired(thread({ resolved: { by: "", at: "2026-12-01T00:00:00Z" } }), now)).toBe(false);
  });

  it("sorts by position in the page, then by date", () => {
    const a = thread({ id: "aaaa", created: "2026-01-02" });
    const b = thread({ id: "bbbb", created: "2026-01-01" });
    const c = thread({ id: "cccc", created: "2026-01-01", anchor: "file" });
    const text = "x [💬bbbb] y [💬aaaa]";
    expect(sortForFile([a, c, b], text).map((t) => t.id)).toEqual(["bbbb", "aaaa", "cccc"]);
  });
});

class FakeAdapter implements Adapter {
  files = new Map<string, { data: string; mtime: number }>();
  folders = new Set<string>();
  private clock = 1;

  async exists(p: string) {
    return this.files.has(p) || this.folders.has(p);
  }
  async list(dir: string) {
    const files = [...this.files.keys()].filter(
      (p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/")
    );
    return { files, folders: [] };
  }
  async read(p: string) {
    return this.files.get(p)!.data;
  }
  async write(p: string, data: string) {
    this.files.set(p, { data, mtime: this.clock++ });
  }
  async remove(p: string) {
    this.files.delete(p);
  }
  async mkdir(p: string) {
    this.folders.add(p);
  }
  async stat(p: string) {
    const f = this.files.get(p);
    return f ? { mtime: f.mtime, size: f.data.length } : null;
  }
}

describe("store", () => {
  it("saves, moves to the archive on resolve, picks up teammates' files and cleans up", async () => {
    const fs = new FakeAdapter();
    const store = new ThreadStore(fs);
    let changes = 0;
    store.onChange(() => changes++);

    await store.save(thread());
    expect([...fs.files.keys()]).toEqual([".comments/abc123.json"]);

    await store.save(thread({ resolved: { by: "Sam", at: "2026-10-01T00:00:00Z" } }));
    expect([...fs.files.keys()]).toEqual([".comments/archive/abc123.json"]);

    // A teammate's thread arrives with a pull.
    await fs.write(".comments/zzzz99.json", serializeThread(thread({ id: "zzzz99", path: "b.md" })));
    await store.scan();
    expect(store.open().map((t) => t.id)).toEqual(["zzzz99"]);

    // …and is removed by another pull.
    await fs.remove(".comments/zzzz99.json");
    await store.scan();
    expect(store.get("zzzz99")).toBeUndefined();

    expect(await store.cleanup(new Date("2026-12-15T00:00:00Z"))).toBe(1);
    expect(fs.files.size).toBe(0);
    expect(changes).toBeGreaterThan(3);
  });

  it("trusts the folder over the resolved field", async () => {
    const fs = new FakeAdapter();
    await fs.write(".comments/abc123.json", serializeThread(thread({ resolved: { by: "x", at: "2026-01-01" } })));
    const store = new ThreadStore(fs);
    await store.scan();
    expect(store.get("abc123")?.resolved).toBeUndefined();
  });
});

describe("table cell anchors", () => {
  it("round-trips row and column ids", () => {
    const text = serializeThread({
      id: "abc123",
      path: "Tasks.table",
      anchor: "cell",
      row: "r1",
      col: "c1",
      created: "2026-11-29T10:00:00.000Z",
      messages: [{ author: "A", at: "2026-11-29T10:00:00.000Z", text: "hi" }]
    });
    const t = parseThread(text)!;
    expect([t.anchor, t.row, t.col]).toEqual(["cell", "r1", "c1"]);
  });

  it("falls back to a file comment without a row", () => {
    expect(parseThread('{"id":"abc123","path":"a.table","anchor":"cell","messages":[]}')!.anchor).toBe("file");
  });
});

describe("canvas point anchors", () => {
  it("round-trips the spot, rounded to whole canvas pixels", () => {
    const text = serializeThread({
      id: "abc123",
      path: "Board.canvas",
      anchor: "point",
      x: -120.4,
      y: 80.6,
      created: "2026-12-02T10:00:00.000Z",
      messages: [{ author: "A", at: "2026-12-02T10:00:00.000Z", text: "hi" }]
    });
    const t = parseThread(text)!;
    expect([t.anchor, t.x, t.y]).toEqual(["point", -120, 81]);
  });

  it("falls back to a file comment without a usable spot", () => {
    expect(parseThread('{"id":"abc123","path":"a.canvas","anchor":"point","x":"1","y":2,"messages":[]}')!.anchor).toBe(
      "file"
    );
    expect(parseThread('{"id":"abc123","path":"a.canvas","anchor":"point","x":1,"messages":[]}')!.x).toBeUndefined();
  });
});

describe("mentions", () => {
  const people = [
    { id: "ada-k3f9", name: "Ada" },
    { id: "ada-l-0001", name: "Ada Lovelace" },
    { id: "sam-0a1b", name: "Sam" }
  ];

  it("turns typed @names into tokens, longest name first, at word boundaries", () => {
    expect(encodeMentions("@Ada Lovelace and @ada, see this", people)).toBe("<@ada-l-0001> and <@ada-k3f9>, see this");
    expect(encodeMentions("@Adam hi", people)).toBe("@Adam hi");
    expect(encodeMentions("mail me at x@Sam.io", people)).toBe("mail me at x@Sam.io");
    expect(encodeMentions("(@Sam)", people)).toBe("(<@sam-0a1b>)");
    expect(encodeMentions("no people", [])).toBe("no people");
  });

  it("lists and splits mentions", () => {
    const text = "Hi <@sam-0a1b> and <@ada-k3f9>, <@sam-0a1b>!";
    expect(mentionIds(text)).toEqual(["sam-0a1b", "ada-k3f9"]);
    expect(splitMentions("Hi <@sam-0a1b>!")).toEqual([{ text: "Hi " }, { mention: "sam-0a1b" }, { text: "!" }]);
    expect(mentionsAsNames(text, (id) => id.split("-")[0]!)).toBe("Hi @sam and @ada, @sam!");
  });

  it("finds the @query being typed", () => {
    expect(mentionQuery("Hey @Ad")).toEqual({ start: 4, query: "Ad" });
    expect(mentionQuery("@")).toEqual({ start: 0, query: "" });
    expect(mentionQuery("Hey @Ada Lo")).toEqual({ start: 4, query: "Ada Lo" });
    expect(mentionQuery("mail x@y")).toBeNull();
    expect(mentionQuery("Hey @Ada is here")).toBeNull();
  });

  it("stores mentions and checks in the file", () => {
    const t = thread({
      messages: [
        {
          author: "Alex",
          at: "2026-11-01T10:00:00.000Z",
          text: "<@sam-0a1b> look",
          mentions: ["sam-0a1b"],
          checkedBy: ["sam-0a1b"]
        }
      ]
    });
    const json = serializeThread(t);
    expect(JSON.parse(json).messages[0]).toEqual({
      author: "Alex",
      at: "2026-11-01T10:00:00.000Z",
      text: "<@sam-0a1b> look",
      mentions: ["sam-0a1b"],
      checkedBy: ["sam-0a1b"]
    });
    expect(parseThread(json)).toEqual(t);
  });

  it("keeps a mention open until ✓, even after a reply; resolving closes it", () => {
    const t = thread({
      messages: [
        { author: "Alex", at: "2026-11-01T10:00:00.000Z", text: "<@sam-0a1b> look" },
        { author: "Sam", authorId: "sam-0a1b", at: "2026-11-01T11:00:00.000Z", text: "on it" }
      ]
    });
    expect(openMentions([t], "sam-0a1b").map((m) => m.index)).toEqual([0]);
    expect(openMentions([t], "ada-k3f9")).toEqual([]);
    const checked = setChecked(t, 0, "sam-0a1b", true);
    expect(checked.messages[0]!.checkedBy).toEqual(["sam-0a1b"]);
    expect(openMentions([checked], "sam-0a1b")).toEqual([]);
    const undone = setChecked(checked, 0, "sam-0a1b", false);
    expect(undone.messages[0]!.checkedBy).toBeUndefined();
    expect(openMentions([{ ...t, resolved: { by: "Alex", at: "2026-11-02T00:00:00.000Z" } }], "sam-0a1b")).toEqual([]);
  });
});

describe("middleEllipsis", () => {
  it("keeps short names whole", () => {
    expect(middleEllipsis("Budget.xlsx")).toBe("Budget.xlsx");
  });
  it("cuts long names in the middle, keeping start and end", () => {
    expect(middleEllipsis("Game_funding_grants_publishers_2027.xlsx")).toBe("Game_funding_gr…2027.xlsx");
  });
});
