import { describe, expect, it } from "vitest";
import { findHighlights, parsePrefix } from "../src/colors";
import { searchBlocks } from "../src/blocks";
import {
  addFootnote,
  applyEdit,
  insertBlock,
  makeCallout,
  nextFootnote,
  setColor,
  setHeading,
  setLinePrefix,
  type TextEdit,
  toggleInline
} from "../src/format";
import { mentionTrigger, slashTrigger } from "../src/triggers";

/** Runs an edit on text where [ and ] mark the selection (| = cursor); returns the result marked the same way. */
function run(marked: string, fn: (doc: string, from: number, to: number) => TextEdit): string {
  let doc = marked;
  let from: number;
  let to: number;
  if (doc.includes("|")) {
    from = to = doc.indexOf("|");
    doc = doc.replace("|", "");
  } else {
    from = doc.indexOf("[");
    doc = doc.replace("[", "");
    to = doc.indexOf("]");
    doc = doc.replace("]", "");
  }
  const edit = fn(doc, from, to);
  const out = applyEdit(doc, edit);
  if (edit.selFrom === edit.selTo) return out.slice(0, edit.selFrom) + "|" + out.slice(edit.selFrom);
  return out.slice(0, edit.selFrom) + "[" + out.slice(edit.selFrom, edit.selTo) + "]" + out.slice(edit.selTo);
}

describe("toggleInline", () => {
  const bold = (d: string, a: number, b: number) => toggleInline(d, a, b, "**");
  const italic = (d: string, a: number, b: number) => toggleInline(d, a, b, "*");

  it("wraps and unwraps", () => {
    expect(run("a [word] b", bold)).toBe("a **[word]** b");
    expect(run("a **[word]** b", bold)).toBe("a [word] b");
    expect(run("a [**word**] b", bold)).toBe("a [word] b");
  });

  it("keeps spaces outside the markers", () => {
    expect(run("a[ word ]b", bold)).toBe("a **[word]** b");
  });

  it("inserts empty markers at a cursor", () => {
    expect(run("a | b", bold)).toBe("a **|** b");
  });

  it("tells italic from bold", () => {
    expect(run("**[x]**", italic)).toBe("***[x]***");
    expect(run("***[x]***", italic)).toBe("**[x]**");
    expect(run("*[x]*", italic)).toBe("[x]");
    expect(run("*[x]*", bold)).toBe("***[x]***");
  });

  it("does each line, skipping list markers and blank lines", () => {
    expect(run("[- one\n\n- two]", bold)).toBe("- **[one**\n\n- **two]**");
  });
});

describe("setColor", () => {
  const red = { color: "red", kind: "highlight" } as const;
  const blueText = { color: "blue", kind: "text" } as const;

  it("wraps a selection", () => {
    expect(run("a [word] b", (d, x, y) => setColor(d, x, y, red))).toBe("a ==red:[word]== b");
    expect(run("a [word] b", (d, x, y) => setColor(d, x, y, blueText))).toBe("a ==blue-text:[word]== b");
    expect(run("a [word] b", (d, x, y) => setColor(d, x, y, "plain"))).toBe("a ==[word]== b");
  });

  it("changes or removes an existing span", () => {
    expect(run("a ==red:[word]== b", (d, x, y) => setColor(d, x, y, blueText))).toBe("a ==blue-text:[word]== b");
    expect(run("a ==[word]== b", (d, x, y) => setColor(d, x, y, red))).toBe("a ==red:[word]== b");
    expect(run("a ==red:[word]== b", (d, x, y) => setColor(d, x, y, "none"))).toBe("a [word] b");
    expect(run("a ==red:wo|rd== b", (d, x, y) => setColor(d, x, y, "plain"))).toBe("a ==[word]== b");
  });

  it("does nothing for none on plain text", () => {
    expect(run("a [word] b", (d, x, y) => setColor(d, x, y, "none"))).toBe("a [word] b");
  });
});

describe("colour syntax", () => {
  it("parses only known lowercase colours followed by text", () => {
    expect(parsePrefix("red:x")).toEqual({ color: "red", kind: "highlight", length: 4 });
    expect(parsePrefix("grey-text:x")).toEqual({ color: "grey", kind: "text", length: 10 });
    expect(parsePrefix("Red:x")).toBeNull();
    expect(parsePrefix("red: x")).toBeNull();
    expect(parsePrefix("note:x")).toBeNull();
  });

  it("finds highlights outside inline code", () => {
    const spans = findHighlights("==red:a== `==b==` ==c==");
    expect(spans.map((s) => [s.from, s.to, s.prefix?.color ?? null])).toEqual([
      [0, 9, "red"],
      [18, 23, null]
    ]);
  });
});

describe("line edits", () => {
  it("sets headings", () => {
    expect(run("## Ti|tle", (d, a, b) => setHeading(d, a, b, 1))).toBe("# Ti|tle");
    expect(run("Ti|tle", (d, a, b) => setHeading(d, a, b, 3))).toBe("### Ti|tle");
    expect(run("# Ti|tle", (d, a, b) => setHeading(d, a, b, 0))).toBe("Ti|tle");
  });

  it("replaces block markers and numbers lists", () => {
    expect(run("- [ ] ta|sk", (d, a, b) => setLinePrefix(d, a, b, "# "))).toBe("# ta|sk");
    expect(run("[a\nb]", (d, a, b) => setLinePrefix(d, a, b, "1. "))).toBe("1. [a\n2. b]");
    expect(run("  - it|em", (d, a, b) => setLinePrefix(d, a, b, "- [ ] "))).toBe("  - [ ] it|em");
  });

  it("makes callouts and changes their type", () => {
    expect(run("[one\ntwo]", (d, a, b) => makeCallout(d, a, b, "tip"))).toBe("> [!tip]\n[> one\n> two]");
    expect(run("|", (d, a, b) => makeCallout(d, a, b, "note"))).toBe("> [!note]\n> |");
    expect(run("> [!note] Hi\n> bo|dy", (d, a, b) => makeCallout(d, a, b, "warning"))).toBe("> [!warning] Hi\n> bo|dy");
  });
});

describe("footnotes", () => {
  it("numbers after the highest one", () => {
    expect(nextFootnote("a[^1] b[^4]\n\n[^1]: x")).toBe(5);
    expect(nextFootnote("nothing")).toBe(1);
  });

  it("adds the reference and the definition at the end", () => {
    expect(run("Some| text\n", (d, _a, b) => addFootnote(d, b))).toBe("Some[^1] text\n\n[^1]: |");
    expect(run("A[^1] b|\n\n[^1]: one\n", (d, _a, b) => addFootnote(d, b))).toBe("A[^1] b[^2]\n\n[^1]: one\n[^2]: |");
  });

  it("handles a cursor in trailing blank lines", () => {
    expect(run("Text\n\n|", (d, _a, b) => addFootnote(d, b))).toBe("Text[^1]\n\n[^1]: |");
  });
});

describe("insertBlock", () => {
  it("replaces an empty line", () => {
    expect(run("a\n\n|\n", (d, a) => insertBlock(d, a, "```\n\n```", 4))).toBe("a\n\n```\n|\n```\n");
  });

  it("goes below a line with text", () => {
    expect(run("he|llo\nnext", (d, a) => insertBlock(d, a, "![[x.figma]]\n"))).toBe("hello\n![[x.figma]]\n|\nnext");
  });

  it("keeps a divider away from a paragraph", () => {
    expect(run("para\n|", (d, a) => insertBlock(d, a, "---\n"))).toBe("para\n\n---\n|");
    expect(run("pa|ra", (d, a) => insertBlock(d, a, "---\n"))).toBe("para\n\n---\n|");
  });
});

describe("triggers", () => {
  it("opens the / menu at line start or after a space", () => {
    expect(slashTrigger("/")).toEqual({ start: 0, query: "" });
    expect(slashTrigger("text /h1")).toEqual({ start: 5, query: "h1" });
    expect(slashTrigger("a/b")).toBeNull();
    expect(slashTrigger("/ x")).toBeNull();
    expect(slashTrigger("http://x")).toBeNull();
  });

  it("opens the @ picker at a word start, not in emails", () => {
    expect(mentionTrigger("@")).toEqual({ start: 0, query: "" });
    expect(mentionTrigger("see @meet")).toEqual({ start: 4, query: "meet" });
    expect(mentionTrigger("see @meeting no")).toEqual({ start: 4, query: "meeting no" });
    expect(mentionTrigger("(@x")).toEqual({ start: 1, query: "x" });
    expect(mentionTrigger("me@mail.com")).toBeNull();
    expect(mentionTrigger("@a  ")).toBeNull();
    expect(mentionTrigger("@ a")).toBeNull();
  });
});

describe("searchBlocks", () => {
  it("ranks title starts first and matches keywords", () => {
    expect(searchBlocks("h")[0]!.id).toBe("h1");
    expect(searchBlocks("todo")[0]!.id).toBe("todo");
    expect(searchBlocks("warn")[0]!.id).toBe("callout-warning");
    expect(searchBlocks("zzz")).toEqual([]);
  });
});
