import { describe, expect, it } from "vitest";
import { EditorState } from "../src/editor/state";
import { appendBlock, blockInsert, fileName } from "../src/note/text";
import { isSketch, readSketch, writeSketch } from "../src/sketch/file";
import {
  DEFAULT_STYLE,
  type PathShape,
  type Shape,
  boundsOf,
  canvasHeight,
  emptySketch,
  contains,
  resize,
  resizeByHandle,
  rotate,
  snapAngle,
  squareCorner,
  toPath,
  translate,
  validRatio
} from "../src/sketch/model";
import { copiesOf, group, moveNextTo, reorder, ungroup, withGroups } from "../src/sketch/groups";
import { type PathNode, insertNode, moveHandle, nearestOnPath, pathData, toggleSmooth } from "../src/sketch/path";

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
    expect(ids(moveNextTo(all, new Set(["a"]), new Set(["c"]), true))).toBe("bca");
    expect(ids(moveNextTo(all, new Set(["c"]), new Set(["a"]), false))).toBe("cab");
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
    state.toggleHidden(new Set([copy!.id]));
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

describe("rotation", () => {
  it("turns boxes around a point, and keeps the angle in the picture", () => {
    const turned = rotate(rect("a"), 90, [60, 45]);
    expect(turned).toMatchObject({ x: 10, y: 20, rotation: 90 });
    expect(boundsOf(turned)).toEqual({ x: 35, y: -5, w: 50, h: 100 });
    expect(rotate(turned, -90, [60, 45])).toEqual(rect("a"));
    const sketch = { ratio: { w: 16, h: 9 }, shapes: [turned, rotate(text, 30, [0, 0])] };
    expect(writeSketch(sketch)).toContain('transform="rotate(90 60 45)"');
    expect(readSketch(writeSketch(sketch))).toEqual(sketch);
  });

  it("moves the points of drawings", () => {
    expect(rotate(pen, 180, [0, 0])).toMatchObject({
      points: [
        [0, 0],
        [-10, -20]
      ]
    });
  });

  it("resizes a turned box without moving the opposite side", () => {
    // Turned a quarter: its right side is at the bottom of the screen.
    const turned = rotate(rect("a"), 90, [60, 45]);
    const wider = resizeByHandle(turned, 1, 0, [60, 135], false);
    expect(boundsOf(wider)).toEqual({ x: 35, y: -5, w: 50, h: 140 });
  });
});

describe("paths", () => {
  const corners: PathNode[] = [{ p: [0, 0] }, { p: [100, 0] }, { p: [100, 100] }];
  const arch: PathNode[] = [
    { p: [0, 0], out: [0, -100] },
    { p: [100, 0], in: [100, -100] }
  ];

  it("draws straight and curved segments", () => {
    expect(pathData(corners, true)).toBe("M 0 0 L 100 0 L 100 100 L 0 0 Z");
    expect(pathData(arch, false)).toBe("M 0 0 C 0 -100 100 -100 100 0");
    expect(boundsOf({ ...DEFAULT_STYLE, id: "c", type: "path", nodes: arch, closed: false })).toEqual({
      x: 0,
      y: -75,
      w: 100,
      h: 75
    });
  });

  it("adds a point without changing the curve", () => {
    const split = insertNode(arch, false, 0, 0.5);
    expect(split).toHaveLength(3);
    expect(split[1]).toEqual({ p: [50, -75], in: [25, -75], out: [75, -75] });
    expect(nearestOnPath(split, false, [50, -80])!.distance).toBeCloseTo(5);
  });

  it("keeps smooth points smooth, unless told otherwise", () => {
    const node: PathNode = { p: [0, 0], in: [-10, 0], out: [10, 0] };
    expect(moveHandle(node, "out", [0, 20], false).in).toEqual([0, -20]);
    expect(moveHandle(node, "out", [0, 20], true).in).toEqual([-10, 0]);
    const smooth = toggleSmooth(corners, false, 1);
    expect(smooth[1]!.in).toBeDefined();
    expect(toggleSmooth(smooth, false, 1)[1]).toEqual({ p: [100, 0] });
  });

  it("turns boxes and circles into points", () => {
    expect(toPath(rect("a"))!.nodes.map((n) => n.p)).toEqual([
      [10, 20],
      [110, 20],
      [110, 70],
      [10, 70]
    ]);
    const circle = toPath({ ...DEFAULT_STYLE, id: "o", type: "ellipse", x: 10, y: 20, w: 100, h: 50 })!;
    expect(boundsOf(circle)).toEqual({ x: 10, y: 20, w: 100, h: 50 });
    expect(toPath(text)).toBeNull();
    const sketch = { ratio: { w: 16, h: 9 }, shapes: [circle] };
    expect(readSketch(writeSketch(sketch))).toEqual(sketch);
  });

  it("draws with the pen, one undo step per path", () => {
    const state = new EditorState(emptySketch());
    state.setTool("path");
    state.addDraftNode({ p: [0, 0] });
    state.addDraftNode({ p: [50, 0] });
    state.addDraftNode({ p: [50, 50] });
    state.undo();
    state.addDraftNode({ p: [50, 0.2] });
    state.finishPath();
    expect(state.sketch.shapes[0]).toMatchObject({ type: "path", closed: false });
    expect((state.sketch.shapes[0] as PathShape).nodes).toHaveLength(2);
    state.undo();
    expect(state.sketch.shapes).toHaveLength(0);
  });

  it("only changes a shape once a point is edited", () => {
    const state = new EditorState({ ...emptySketch(), shapes: [rect("a")] });
    expect(state.editPoints("a")).toBe(true);
    expect(state.dirty).toBe(false);
    state.nodes = new Set([0]);
    state.removeNodes();
    expect(state.sketch.shapes[0]).toMatchObject({ type: "path", closed: true });
    state.undo();
    expect(state.sketch.shapes[0]!.type).toBe("rect");
  });
});

describe("line and fill switches", () => {
  it("brings the same colour back", () => {
    const state = new EditorState({ ...emptySketch(), shapes: [{ ...rect("a"), stroke: "#228be6" }] });
    state.select(["a"]);
    state.setColorOn("stroke", false);
    expect(state.sketch.shapes[0]!.stroke).toBeNull();
    state.setColorOn("stroke", true);
    expect(state.sketch.shapes[0]!.stroke).toBe("#228be6");
    state.setColorOn("fill", true);
    expect(state.sketch.shapes[0]!.fill).toBe("#a5d8ff");
  });
});

describe("groups", () => {
  const all = [rect("a"), rect("b"), rect("c"), rect("d")];
  const grouped = group(all, new Set(["a", "c"]));

  it("gathers the shapes where the topmost one is", () => {
    expect(ids(grouped)).toBe("bacd");
    expect(withGroups(grouped, ["a"])).toEqual(["a", "c"]);
    // A new group lands beside an existing one, not in the middle of it.
    const three = [rect("e"), ...group(all, new Set(["a", "b", "c"]))];
    expect(ids(group(three, new Set(["e", "b"])))).toBe("acebd");
    expect(ungroup(grouped, new Set(["c"])).some((s) => s.group)).toBe(false);
  });

  it("moves a group as one, and its shapes inside it", () => {
    expect(ids(reorder(grouped, new Set(["a", "c"]), 1))).toBe("bdac");
    expect(ids(reorder(grouped, new Set(["b"]), 1))).toBe("acbd");
    expect(ids(reorder(grouped, new Set(["a"]), 1))).toBe("bcad");
    expect(ids(reorder(grouped, new Set(["c"]), 1))).toBe("bacd");
  });

  it("copies into a group of its own", () => {
    const [a, c] = copiesOf(grouped.slice(1, 3));
    expect(a!.group).toBe(c!.group);
    expect(a!.group).not.toBe(grouped[1]!.group);
    expect(copiesOf([grouped[1]!])[0]!.group).toBeUndefined();
  });

  it("is saved, and ends when one shape is left", () => {
    const sketch = { ratio: { w: 16, h: 9 }, shapes: grouped.map((s) => ({ ...s })) };
    expect(readSketch(writeSketch(sketch))).toEqual(sketch);
    const state = new EditorState(sketch);
    state.remove(new Set(["a"]));
    expect(state.sketch.shapes.some((s) => s.group)).toBe(false);
  });

  it("copies, cuts and pastes", () => {
    const state = new EditorState({ ...emptySketch(), shapes: [rect("a")] });
    state.select(["a"]);
    state.copy();
    state.paste();
    state.paste();
    expect(state.sketch.shapes.map((s) => boundsOf(s).x)).toEqual([10, 34, 58]);
    state.cut();
    expect(state.sketch.shapes).toHaveLength(2);
    state.paste();
    expect(boundsOf(state.selected()[0]!).x).toBe(58);
  });
});

describe("inside a shape", () => {
  it("counts the middle of unfilled boxes, circles and closed paths", () => {
    expect(contains(rect("a"), [60, 45])).toBe(true);
    expect(contains(rect("a"), [5, 45])).toBe(false);
    expect(contains(rotate(rect("a"), 90, [60, 45]), [60, 90])).toBe(true);
    const circle = toPath({ ...DEFAULT_STYLE, id: "o", type: "ellipse", x: 0, y: 0, w: 100, h: 100 })!;
    expect(contains(circle, [50, 50])).toBe(true);
    expect(contains(circle, [4, 4])).toBe(false);
    expect(contains(pen, [5, 10])).toBe(false);
  });
});
