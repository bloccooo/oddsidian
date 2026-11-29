import { describe, expect, it } from "vitest";
import { parseCalloutMeta, setCalloutStyle } from "../src/callouts";
import { type BlockType, convertBlock } from "../src/convert";
import { applyEdit } from "../src/format";

/** [ ] = selection, ¦ = cursor, in and out. */
function turn(marked: string, type: BlockType): string {
  let doc = marked;
  let from: number;
  let to: number;
  if (doc.includes("¦")) {
    from = to = doc.indexOf("¦");
    doc = doc.replace("¦", "");
  } else {
    from = doc.indexOf("[");
    doc = doc.replace("[", "");
    to = doc.indexOf("]");
    doc = doc.replace("]", "");
  }
  const edit = convertBlock(doc, from, to, type);
  const out = applyEdit(doc, edit);
  if (edit.selFrom === edit.selTo) return out.slice(0, edit.selFrom) + "¦" + out.slice(edit.selFrom);
  return out.slice(0, edit.selFrom) + "[" + out.slice(edit.selFrom, edit.selTo) + "]" + out.slice(edit.selTo);
}

describe("convertBlock: line types", () => {
  it("keeps the cursor on its words", () => {
    expect(turn("Hel¦lo", "h1")).toBe("# Hel¦lo");
    expect(turn("## Hel¦lo", "bullet")).toBe("- Hel¦lo");
    expect(turn("- [ ] Hel¦lo", "text")).toBe("Hel¦lo");
    expect(turn("1. Hel¦lo", "todo")).toBe("- [ ] Hel¦lo");
  });

  it("does each selected line, keeping blank lines and nesting", () => {
    expect(turn("[one\n  two\n\nthree]", "numbered")).toBe("[1. one\n  1. two\n\n2. three]");
    expect(turn("a\n[- one\n- two]\nb", "h2")).toBe("a\n[## one\n## two]\nb");
  });

  it("only touches the selected lines", () => {
    expect(turn("x\nmid¦dle\ny", "quote")).toBe("x\n> mid¦dle\ny");
  });

  it("works on an empty line (the / menu)", () => {
    expect(turn("¦", "h1")).toBe("# ¦");
    expect(turn("¦", "todo")).toBe("- [ ] ¦");
  });
});

describe("convertBlock: containers", () => {
  it("wraps lines in a callout, title left to the writer", () => {
    expect(turn("[one\n\ntwo]", "callout")).toBe("[> [!note]\n> one\n>\n> two]");
    expect(turn("¦", "callout")).toBe("> [!note] ¦");
  });

  it("converts the whole quote or callout the cursor is in", () => {
    expect(turn("> one\n> tw¦o", "callout")).toBe("> [!note]\n> one\n> tw¦o");
    expect(turn("> [!tip|red] My title\n> bo¦dy", "text")).toBe("My title\nbo¦dy");
    expect(turn("> [!note]\n> a\n> b¦", "bullet")).toBe("- a\n- b¦");
  });

  it("makes and unmakes code blocks without touching code", () => {
    expect(turn("¦", "code")).toBe("```\n¦\n```");
    expect(turn("[- a\n- b]", "code")).toBe("[```\na\nb\n```]");
    expect(turn("```js\n# not a heading\nx¦\n```", "text")).toBe("# not a heading\nx¦");
  });
});

describe("callout style", () => {
  it("reads colour and icon from the metadata", () => {
    expect(parseCalloutMeta("red rocket")).toEqual({ color: "red", icon: "rocket" });
    expect(parseCalloutMeta("wide")).toEqual({ color: null, icon: null });
    expect(parseCalloutMeta(undefined)).toEqual({ color: null, icon: null });
  });

  it("writes them, keeping the title, fold marker and other metadata", () => {
    expect(setCalloutStyle("> [!note] Title", { color: "blue" })).toBe("> [!note|blue] Title");
    expect(setCalloutStyle("> [!note|blue]- Title", { icon: "star" })).toBe("> [!note|blue star]- Title");
    expect(setCalloutStyle("> [!note|wide blue star]", { color: null })).toBe("> [!note|star wide]");
    expect(setCalloutStyle("> [!note|blue]", { color: null })).toBe("> [!note]");
    expect(setCalloutStyle("> > [!tip] x", { color: "red" })).toBe("> > [!tip|red] x");
    expect(setCalloutStyle("plain", { color: "red" })).toBe("plain");
  });
});
