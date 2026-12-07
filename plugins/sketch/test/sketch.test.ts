import { describe, expect, it } from "vitest";
import { EditorState } from "../src/editor/state";
import { appendBlock, blockInsert, fileName } from "../src/note/text";
import { isSketch, readSketch, writeSketch } from "../src/sketch/file";
import {
  DEFAULT_STYLE,
  type Shape,
  boundsOf,
  canvasHeight,
  emptySketch,
  moveNextTo,
  reorder,
  resize,
  snapAngle,
  squareCorner,
  translate,
  validRatio
} from "../src/sketch/model";

const rect = (id: string): Shape => ({ ...DEFAULT_STYLE, id, type: "rect", x: 10, y: 20, w: 100, h: 50 });
const pen: Shape = {
  ...DEFAULT_STYLE,
  id: "p",
  type: "pen",
  points: [
    [0, 0],
    [10, 20]
  ]
};
const text: Shape = { ...DEFAULT_STYLE, id: "t", type: "text", x: 5, y: 5, text: 'a < b & "c" ]]> d\nsecond' };
const ids = (s: Shape[]) => s.map((x) => x.id).join("");

describe("canvas", () => {
  it("is 16:9 by default and follows the ratio", () => {
    expect(canvasHeight(emptySketch().ratio)).toBe(900);
    expect(canvasHeight({ w: 1, h: 1 })).toBe(1600);
  });

  it("refuses unusable ratios", () => {
    expect(validRatio(21, 9)).toEqual({ w: 21, h: 9 });
    expect(validRatio(0, 9)).toBeNull();
    expect(validRatio(100, 1)).toBeNull();
  });
});

describe("geometry", () => {
  it("moves and stretches shapes", () => {
    expect(boundsOf(translate(rect("a"), 5, -5))).toEqual({ x: 15, y: 15, w: 100, h: 50 });
    expect(boundsOf(resize(pen, boundsOf(pen), { x: 0, y: 0, w: 20, h: 10 }))).toEqual({ x: 0, y: 0, w: 20, h: 10 });
  });

  it("keeps shapes regular with Shift", () => {
    expect(snapAngle([0, 0], [100, 8])[1]).toBe(0);
    expect(squareCorner([0, 0], [-30, 10])).toEqual([-30, 30]);
  });

  it("reorders shapes", () => {
    const all = [rect("a"), rect("b"), rect("c")];
    expect(ids(reorder(all, new Set(["a"]), 1))).toBe("bac");
    expect(ids(reorder(all, new Set(["c"]), 1))).toBe("abc");
    expect(ids(reorder(all, new Set(["b", "c"]), -1))).toBe("bca");
    expect(ids(moveNextTo(all, "a", "c", true))).toBe("bca");
    expect(ids(moveNextTo(all, "c", "a", false))).toBe("cab");
  });
});

describe("sketch file", () => {
  const sketch = { ratio: { w: 4, h: 3 }, shapes: [rect("a"), pen, text, { ...rect("h"), hidden: true }] };

  it("reads back what it wrote", () => {
    expect(readSketch(writeSketch(sketch))).toEqual(sketch);
  });

  it("is a picture at full canvas size, without hidden shapes", () => {
    const svg = writeSketch(sketch);
    expect(svg).toContain('width="1600" height="1200" viewBox="0 0 1600 1200"');
    // The background and the one visible rectangle.
    expect(svg.match(/<rect /g)).toHaveLength(2);
    expect(svg).toContain("a &lt; b &amp; &quot;c&quot; ]]&gt; d</tspan>");
  });

  it("leaves other SVGs alone", () => {
    expect(isSketch("<svg><rect/></svg>")).toBe(false);
    expect(readSketch("<svg/>")).toBeNull();
  });
});

describe("editor state", () => {
  it("undoes and redoes", () => {
    const state = new EditorState(emptySketch());
    state.add(rect("a"));
    expect(state.dirty).toBe(true);
    state.undo();
    expect(state.sketch.shapes).toHaveLength(0);
    expect(state.dirty).toBe(false);
    state.redo();
    expect(state.sketch.shapes).toHaveLength(1);
  });

  it("makes a whole slider drag one step", () => {
    const state = new EditorState({ ...emptySketch(), shapes: [rect("a")] });
    state.select(["a"]);
    state.setStyle({ opacity: 0.8 }, false);
    state.setStyle({ opacity: 0.5 }, false);
    state.setStyle({ opacity: 0.4 });
    expect(state.sketch.shapes[0]!.opacity).toBe(0.4);
    state.undo();
    expect(state.sketch.shapes[0]!.opacity).toBe(1);
    expect(state.canUndo).toBe(false);
  });

  it("duplicates, hides and deletes", () => {
    const state = new EditorState({ ...emptySketch(), shapes: [rect("a")] });
    state.select(["a"]);
    state.duplicate();
    expect(state.sketch.shapes).toHaveLength(2);
    const [copy] = state.selected();
    state.toggleHidden(copy!.id);
    expect(state.selection.size).toBe(0);
    state.remove(new Set(["a"]));
    expect(state.sketch.shapes).toHaveLength(1);
  });
});

describe("putting it in a note", () => {
  it("names files by date", () => {
    expect(fileName("Sketch", "svg", new Date(2026, 11, 7, 9, 5, 3))).toBe("Sketch 2026-12-07 09.05.03.svg");
  });

  it("puts the picture on its own line", () => {
    expect(blockInsert("", 0, "![[a]]")).toBe("![[a]]\n");
    expect(blockInsert("Some text", 9, "![[a]]")).toBe("\n![[a]]\n");
    expect(appendBlock("Text\n", "![[a]]")).toBe("Text\n\n![[a]]\n");
  });
});
