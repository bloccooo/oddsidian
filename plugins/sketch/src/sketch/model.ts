// What a sketch is made of, and the geometry around it. Pure: no Obsidian or DOM.
// Positions are canvas units: the canvas is always CANVAS_WIDTH wide, its height follows the ratio.
import type { Point } from "@oddsidian/shared/simplify";

export type { Point };

export const CANVAS_WIDTH = 1600;

export interface Ratio {
  w: number;
  h: number;
}

export const RATIOS: Ratio[] = [
  { w: 16, h: 9 },
  { w: 3, h: 2 },
  { w: 4, h: 3 },
  { w: 1, h: 1 },
  { w: 3, h: 4 },
  { w: 9, h: 16 }
];

export function canvasHeight(ratio: Ratio): number {
  return Math.round((CANVAS_WIDTH * ratio.h) / ratio.w);
}

/** Keeps a typed ratio drawable (nothing thinner than 1:5 either way). */
export function validRatio(w: number, h: number): Ratio | null {
  if (!(w > 0) || !(h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  const r = w / h;
  return r >= 0.2 && r <= 5 ? { w, h } : null;
}

export interface Style {
  /** Line colour, and the colour of text. Null: no line. */
  stroke: string | null;
  fill: string | null;
  /** Line width in canvas units. */
  width: number;
  /** 0–1. */
  opacity: number;
  /** Text size in canvas units. */
  size: number;
}

export const DEFAULT_STYLE: Style = { stroke: "#1e1e1e", fill: null, width: 5, opacity: 1, size: 40 };

interface Base extends Style {
  id: string;
  hidden?: boolean;
}

export interface BoxShape extends Base {
  type: "rect" | "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A line or arrow from `a` to `b`. */
export interface LineShape extends Base {
  type: "line" | "arrow";
  a: Point;
  b: Point;
}

export interface PenShape extends Base {
  type: "pen";
  points: Point[];
}

/** `x`, `y` is the top-left corner. Lines break only where typed. */
export interface TextShape extends Base {
  type: "text";
  x: number;
  y: number;
  text: string;
}

export type Shape = BoxShape | LineShape | PenShape | TextShape;
export type ShapeType = Shape["type"];

export interface Sketch {
  ratio: Ratio;
  /** Bottom first. */
  shapes: Shape[];
}

export function emptySketch(): Sketch {
  return { ratio: { w: 16, h: 9 }, shapes: [] };
}

/** Which style settings mean something for a kind of shape. */
export function styleFields(type: ShapeType): { fill: boolean; width: boolean; size: boolean } {
  return {
    fill: type === "rect" || type === "ellipse" || type === "pen",
    width: type !== "text",
    size: type === "text"
  };
}

const LABELS: Record<ShapeType, string> = {
  rect: "Rectangle",
  ellipse: "Circle",
  line: "Line",
  arrow: "Arrow",
  pen: "Drawing",
  text: "Text"
};

/** Name in the shape list. */
export function labelOf(shape: Shape): string {
  if (shape.type === "text") return shape.text.split("\n")[0]!.trim() || LABELS.text;
  return LABELS[shape.type];
}

let counter = 0;
export function newId(): string {
  counter += 1;
  return `${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

// ---------------------------------------------------------------- geometry

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const TEXT_LINE_HEIGHT = 1.25;

/** Width of one line of text at a size; the editor passes a real measure, tests a rough one. */
export type Measure = (line: string, size: number) => number;
export const roughMeasure: Measure = (line, size) => line.length * size * 0.55;

export const round = (n: number) => Math.round(n * 10) / 10;

export function boxBetween(a: Point, b: Point): Bounds {
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
}

function boundsOfPoints(points: Point[]): Bounds {
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const [x, y] of points) {
    x1 = Math.min(x1, x);
    y1 = Math.min(y1, y);
    x2 = Math.max(x2, x);
    y2 = Math.max(y2, y);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function boundsOf(shape: Shape, measure: Measure = roughMeasure): Bounds {
  switch (shape.type) {
    case "rect":
    case "ellipse":
      return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
    case "line":
    case "arrow":
      return boundsOfPoints([shape.a, shape.b]);
    case "pen":
      return boundsOfPoints(shape.points);
    case "text": {
      const lines = shape.text.split("\n");
      return {
        x: shape.x,
        y: shape.y,
        w: Math.max(...lines.map((l) => measure(l, shape.size))),
        h: lines.length * shape.size * TEXT_LINE_HEIGHT
      };
    }
  }
}

export function unionBounds(all: Bounds[]): Bounds | null {
  if (!all.length) return null;
  return boundsOfPoints(
    all.flatMap((b): Point[] => [
      [b.x, b.y],
      [b.x + b.w, b.y + b.h]
    ])
  );
}

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

export function translate(shape: Shape, dx: number, dy: number): Shape {
  const move = ([x, y]: Point): Point => [round(x + dx), round(y + dy)];
  switch (shape.type) {
    case "line":
    case "arrow":
      return { ...shape, a: move(shape.a), b: move(shape.b) };
    case "pen":
      return { ...shape, points: shape.points.map(move) };
    default:
      return { ...shape, x: round(shape.x + dx), y: round(shape.y + dy) };
  }
}

/** Stretches a rectangle, circle or drawing from its bounds `from` to the box `to`. */
export function resize(shape: Shape, from: Bounds, to: Bounds): Shape {
  if (shape.type === "rect" || shape.type === "ellipse") {
    return { ...shape, x: round(to.x), y: round(to.y), w: round(to.w), h: round(to.h) };
  }
  if (shape.type !== "pen") return shape;
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  return {
    ...shape,
    points: shape.points.map(([x, y]): Point => [round(to.x + (x - from.x) * sx), round(to.y + (y - from.y) * sy)])
  };
}

/** Shift while drawing a line: snaps to every 45°. */
export function snapAngle(a: Point, b: Point): Point {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const angle = Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) / (Math.PI / 4)) * (Math.PI / 4);
  return [round(a[0] + length * Math.cos(angle)), round(a[1] + length * Math.sin(angle))];
}

/** Shift while drawing a box: width = height, towards where the pointer is. */
export function squareCorner(a: Point, b: Point): Point {
  const side = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
  return [a[0] + (b[0] < a[0] ? -side : side), a[1] + (b[1] < a[1] ? -side : side)];
}

// ---------------------------------------------------------------- the list

/** Moves the selected shapes one step up (+1) or down (-1), keeping their order among themselves. */
export function reorder(shapes: Shape[], ids: ReadonlySet<string>, step: 1 | -1): Shape[] {
  const out = shapes.slice();
  const indexes = out.map((_, i) => i);
  if (step === 1) indexes.reverse();
  for (const i of indexes) {
    const j = i + step;
    if (!ids.has(out[i]!.id) || j < 0 || j >= out.length || ids.has(out[j]!.id)) continue;
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Puts shape `id` right above or below shape `target` (dragging in the list). */
export function moveNextTo(shapes: Shape[], id: string, target: string, above: boolean): Shape[] {
  const moved = shapes.find((s) => s.id === id);
  if (!moved || id === target) return shapes;
  const rest = shapes.filter((s) => s.id !== id);
  const i = rest.findIndex((s) => s.id === target);
  if (i === -1) return shapes;
  rest.splice(above ? i + 1 : i, 0, moved);
  return rest;
}
