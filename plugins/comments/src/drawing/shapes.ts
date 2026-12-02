// Drawings on pictures: what's stored in a thread file, and the maths around it.
// Pure (tested): no Obsidian or DOM.
//
// Positions are fractions of the picture (x of its width, y of its height, 0–1), so a drawing
// lines up at any size. Stroke widths and font sizes (`s`) are fractions of the picture's width.

export const COLORS = {
  red: "#f03e3e",
  yellow: "#fcc419",
  green: "#2fb344",
  blue: "#228be6",
  black: "#111111",
  white: "#ffffff"
} as const;

export type Color = keyof typeof COLORS;
export const COLOR_NAMES = Object.keys(COLORS) as Color[];

export type Point = [number, number];

export interface PenShape {
  t: "pen";
  c: Color;
  s: number;
  p: Point[];
}

/** Rectangle, ellipse (inside the box from `a` to `b`) or arrow (from `a` to `b`). */
export interface BoxShape {
  t: "rect" | "ellipse" | "arrow";
  c: Color;
  s: number;
  a: Point;
  b: Point;
}

/** Text in a box: `a` top-left, `b` bottom-right; `s` is the font size. Lines wrap at the box width. */
export interface TextShape {
  t: "text";
  c: Color;
  s: number;
  a: Point;
  b: Point;
  text: string;
}

export type Shape = PenShape | BoxShape | TextShape;

export interface Drawing {
  /** Size of the picture (pixels) when it was drawn on, to notice when it's replaced. */
  w: number;
  h: number;
  shapes: Shape[];
}

/** Pictures that open in Obsidian's own picture tab (SVGs belong to Odd Files). */
export const DRAWABLE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "bmp", "webp", "avif"];

export function isDrawable(extension: string): boolean {
  return DRAWABLE_EXTENSIONS.includes(extension.toLowerCase());
}

/** A contrasting edge for black and white, so they show on any picture. */
export function haloOf(c: Color): string | null {
  if (c === "black") return COLORS.white;
  if (c === "white") return COLORS.black;
  return null;
}

// ---------------------------------------------------------------- numbers

/** 4 decimals: a tenth of a pixel on a 1000 px picture, and short files. */
export function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function roundPoint(p: Point): Point {
  return [round(p[0]), round(p[1])];
}

/** Fewer points along a freehand line, staying within `epsilon` of it (Ramer–Douglas–Peucker). */
export function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points.slice();
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let worst = -1;
    let worstDist = epsilon;
    for (let i = from + 1; i < to; i++) {
      const d = distanceToSegment(points[i]!, points[from]!, points[to]!);
      if (d > worstDist) {
        worst = i;
        worstDist = d;
      }
    }
    if (worst !== -1) {
      keep[worst] = true;
      stack.push([from, worst], [worst, to]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** A finished freehand line: simplified and rounded; consecutive repeats dropped. */
export function finishPen(points: Point[], epsilon = 0.0008): Point[] {
  const out: Point[] = [];
  for (const p of simplify(points, epsilon).map(roundPoint)) {
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
}

/** Rectangles, ellipses and text boxes go from top-left to bottom-right (dragging up/left works too). */
export function normalBox(a: Point, b: Point): { a: Point; b: Point } {
  return {
    a: [round(Math.min(a[0], b[0])), round(Math.min(a[1], b[1]))],
    b: [round(Math.max(a[0], b[0])), round(Math.max(a[1], b[1]))]
  };
}

/** A click without dragging: too small to be a rectangle, ellipse or arrow. */
export function isTiny(a: Point, b: Point, min = 0.004): boolean {
  return Math.abs(a[0] - b[0]) < min && Math.abs(a[1] - b[1]) < min;
}

/** The picture's proportions changed since the drawing was made (it was replaced). */
export function aspectChanged(d: Drawing, w: number, h: number): boolean {
  if (!d.w || !d.h || !w || !h) return false;
  return Math.abs(d.w / d.h - w / h) / (d.w / d.h) > 0.02;
}

// ---------------------------------------------------------------- reading and writing

function isColor(v: unknown): v is Color {
  return typeof v === "string" && v in COLORS;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function point(v: unknown): Point | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const x = num(v[0]);
  const y = num(v[1]);
  return x === null || y === null ? null : [x, y];
}

function parseShape(v: unknown): Shape | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const c = isColor(r.c) ? r.c : "red";
  const s = num(r.s);
  if (s === null || s <= 0) return null;
  if (r.t === "pen") {
    if (!Array.isArray(r.p)) return null;
    const p = r.p.map(point).filter((x): x is Point => x !== null);
    return p.length ? { t: "pen", c, s, p } : null;
  }
  const a = point(r.a);
  const b = point(r.b);
  if (!a || !b) return null;
  if (r.t === "rect" || r.t === "ellipse" || r.t === "arrow") return { t: r.t, c, s, a, b };
  if (r.t === "text" && typeof r.text === "string" && r.text.trim()) return { t: "text", c, s, a, b, text: r.text };
  return null;
}

/** The `drawing` field of a thread file; undefined when missing or unusable. */
export function parseDrawing(v: unknown): Drawing | undefined {
  if (!v || typeof v !== "object") return undefined;
  const r = v as Record<string, unknown>;
  if (!Array.isArray(r.shapes)) return undefined;
  const shapes = r.shapes.map(parseShape).filter((x): x is Shape => x !== null);
  if (!shapes.length) return undefined;
  return { w: num(r.w) ?? 0, h: num(r.h) ?? 0, shapes };
}

/** Key order of a shape in the file. */
function orderedShape(s: Shape): Record<string, unknown> {
  if (s.t === "pen") return { t: s.t, c: s.c, s: s.s, p: s.p };
  if (s.t === "text") return { t: s.t, c: s.c, s: s.s, a: s.a, b: s.b, text: s.text };
  return { t: s.t, c: s.c, s: s.s, a: s.a, b: s.b };
}

/**
 * The drawing as JSON with one shape per line (a freehand line is hundreds of numbers: one per
 * line would make thread files long and their diffs unreadable). `indent` is the indentation of
 * the line holding `"drawing": {`.
 */
export function serializeDrawing(d: Drawing, indent = "  "): string {
  const inner = indent + "  ";
  const shapes = d.shapes.map((s) => `${inner}  ${JSON.stringify(orderedShape(s))}`).join(",\n");
  return `{\n${inner}"w": ${d.w},\n${inner}"h": ${d.h},\n${inner}"shapes": [\n${shapes}\n${inner}]\n${indent}}`;
}
