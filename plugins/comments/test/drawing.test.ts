import { describe, expect, it } from "vitest";
import { shapePath } from "../src/drawing/render";
import {
  type Drawing,
  type Point,
  aspectChanged,
  finishPen,
  haloOf,
  isDrawable,
  isTiny,
  normalBox,
  parseDrawing,
  serializeDrawing,
  simplify
} from "../src/drawing/shapes";
import { parseThread, serializeThread, type Thread } from "../src/thread";

const drawing: Drawing = {
  w: 2000,
  h: 1000,
  shapes: [
    {
      t: "pen",
      c: "red",
      s: 0.004,
      p: [
        [0.1, 0.2],
        [0.15, 0.25]
      ]
    },
    { t: "rect", c: "blue", s: 0.002, a: [0.4, 0.2], b: [0.6, 0.5] },
    { t: "ellipse", c: "green", s: 0.002, a: [0.1, 0.1], b: [0.3, 0.3] },
    { t: "arrow", c: "black", s: 0.003, a: [0.9, 0.9], b: [0.7, 0.6] },
    { t: "text", c: "white", s: 0.02, a: [0.5, 0.5], b: [0.8, 0.56], text: "too dark\nhere" }
  ]
};

describe("isDrawable", () => {
  it("accepts pictures of Obsidian's picture tab, not SVGs", () => {
    for (const ext of ["png", "JPG", "jpeg", "gif", "bmp", "webp", "avif"]) expect(isDrawable(ext)).toBe(true);
    for (const ext of ["svg", "md", "pdf", "glb"]) expect(isDrawable(ext)).toBe(false);
  });
});

describe("haloOf", () => {
  it("edges black and white with the opposite colour", () => {
    expect(haloOf("black")).toBe("#ffffff");
    expect(haloOf("white")).toBe("#111111");
    expect(haloOf("red")).toBeNull();
  });
});

describe("simplify / finishPen", () => {
  it("drops points on a straight line, keeps corners", () => {
    const line: Point[] = [
      [0, 0],
      [0.1, 0],
      [0.2, 0],
      [0.3, 0],
      [0.3, 0.1],
      [0.3, 0.2]
    ];
    expect(simplify(line, 0.001)).toEqual([
      [0, 0],
      [0.3, 0],
      [0.3, 0.2]
    ]);
  });

  it("rounds to 4 decimals and drops repeats", () => {
    expect(
      finishPen([
        [0.123456, 0.5],
        [0.123461, 0.5]
      ])
    ).toEqual([[0.1235, 0.5]]);
  });

  it("keeps a single click as one point", () => {
    expect(finishPen([[0.5, 0.5]])).toEqual([[0.5, 0.5]]);
  });
});

describe("boxes", () => {
  it("orders corners whatever the drag direction", () => {
    expect(normalBox([0.6, 0.5], [0.4, 0.2])).toEqual({ a: [0.4, 0.2], b: [0.6, 0.5] });
  });

  it("treats a click as too small", () => {
    expect(isTiny([0.5, 0.5], [0.501, 0.5])).toBe(true);
    expect(isTiny([0.5, 0.5], [0.55, 0.5])).toBe(false);
  });
});

describe("aspectChanged", () => {
  it("notices a replaced picture with other proportions, not a resize", () => {
    expect(aspectChanged(drawing, 1000, 500)).toBe(false);
    expect(aspectChanged(drawing, 1000, 1000)).toBe(true);
    expect(aspectChanged({ ...drawing, w: 0 }, 1000, 1000)).toBe(false);
  });
});

describe("parseDrawing", () => {
  it("reads what serializeDrawing writes", () => {
    expect(parseDrawing(JSON.parse(serializeDrawing(drawing)))).toEqual(drawing);
  });

  it("skips broken shapes and defaults unknown colours", () => {
    const d = parseDrawing({
      w: 10,
      h: 10,
      shapes: [
        { t: "pen", c: "purple", s: 0.01, p: [[0.1, 0.1], "x"] },
        { t: "rect", c: "red", s: 0.01, a: [0, 0] },
        { t: "text", c: "red", s: 0.01, a: [0, 0], b: [1, 1], text: "   " },
        { t: "blob", c: "red", s: 0.01 },
        { t: "arrow", c: "red", s: -1, a: [0, 0], b: [1, 1] }
      ]
    });
    expect(d).toEqual({ w: 10, h: 10, shapes: [{ t: "pen", c: "red", s: 0.01, p: [[0.1, 0.1]] }] });
  });

  it("is undefined without usable shapes", () => {
    expect(parseDrawing(undefined)).toBeUndefined();
    expect(parseDrawing({ shapes: [] })).toBeUndefined();
    expect(parseDrawing("x")).toBeUndefined();
  });
});

describe("threads with a drawing", () => {
  const thread: Thread = {
    id: "abc123",
    path: "Art/hero.png",
    anchor: "file",
    created: "2026-12-02T10:00:00.000Z",
    drawing,
    messages: [{ author: "Alex", at: "2026-12-02T10:00:00.000Z", text: 'see "@@odd-comments-drawing@@"' }]
  };

  it("round-trips", () => {
    expect(parseThread(serializeThread(thread))).toEqual(thread);
  });

  it("writes one shape per line, before the messages", () => {
    const text = serializeThread(thread);
    const lines = text.split("\n");
    expect(lines.filter((l) => l.trimStart().startsWith('{"t":'))).toHaveLength(drawing.shapes.length);
    expect(text.indexOf('"drawing"')).toBeLessThan(text.indexOf('"messages"'));
    expect(text).toContain('see \\"@@odd-comments-drawing@@\\"');
  });

  it("allows a drawing without a message", () => {
    const silent = { ...thread, messages: [{ ...thread.messages[0]!, text: "" }] };
    expect(parseThread(serializeThread(silent))?.messages[0]?.text).toBe("");
  });

  it("leaves threads without a drawing as before", () => {
    const { drawing: _, ...plain } = thread;
    expect(serializeThread(plain)).not.toContain(`"drawing":`);
  });
});

describe("shapePath", () => {
  it("draws a click as a dot and boxes in picture pixels", () => {
    expect(shapePath({ t: "pen", c: "red", s: 0.01, p: [[0.5, 0.5]] }, 200, 100)).toBe("M 100 50 L 100 50");
    expect(shapePath({ t: "rect", c: "red", s: 0.01, a: [0.1, 0.1], b: [0.5, 0.5] }, 200, 100)).toBe(
      "M 20 10 H 100 V 50 H 20 Z"
    );
  });

  it("gives an arrow a head at its end", () => {
    const d = shapePath({ t: "arrow", c: "red", s: 0.01, a: [0, 0.5], b: [1, 0.5] }, 100, 100);
    expect(d.startsWith("M 0 50 L 100 50 M ")).toBe(true);
    // Line to the tip, then wing → tip → wing; both wings behind the tip.
    expect(d.match(/L 100 50/g)).toHaveLength(2);
    const wings = [...d.matchAll(/(?:M|L) ([\d.]+) ([\d.]+)/g)]
      .map((m) => Number(m[1]))
      .filter((x) => x !== 0 && x !== 100);
    expect(wings).toHaveLength(2);
    for (const x of wings) expect(x).toBeLessThan(100);
  });
});
