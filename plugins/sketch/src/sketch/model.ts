// What a sketch is made of, and the geometry around it. Pure: no Obsidian or DOM.
// Positions are canvas units: the canvas is always CANVAS_WIDTH wide, its height follows the ratio.
import type { Point } from "@oddsidian/shared/simplify";
import { type PathNode, extentPoints, mapNodes, pointOn, segmentsOf } from "./path";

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
  /** Shapes with the same tag are grouped (see groups.ts). */
  group?: string;
}

export interface BoxShape extends Base {
  type: "rect" | "ellipse";
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees clockwise, around the centre. */
  rotation?: number;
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

/** Drawn with the pen tool, or any shape whose points were edited. */
export interface PathShape extends Base {
  type: "path";
  nodes: PathNode[];
  closed: boolean;
}

/** `x`, `y` is the top-left corner. Lines break only where typed. */
export interface TextShape extends Base {
  type: "text";
  x: number;
  y: number;
  text: string;
  /** Degrees clockwise, around the top-left corner. */
  rotation?: number;
}

export type Shape = BoxShape | LineShape | PenShape | PathShape | TextShape;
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
    fill: type === "rect" || type === "ellipse" || type === "pen" || type === "path",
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
  path: "Path",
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

/** The box of a shape before its rotation. */
export function localBounds(shape: Shape, measure: Measure = roughMeasure): Bounds {
  switch (shape.type) {
    case "rect":
    case "ellipse":
      return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
    case "line":
    case "arrow":
      return boundsOfPoints([shape.a, shape.b]);
    case "pen":
      return boundsOfPoints(shape.points);
    case "path":
      return boundsOfPoints(extentPoints(shape.nodes, shape.closed));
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

export function rotationOf(shape: Shape): number {
  return ("rotation" in shape && shape.rotation) || 0;
}

/** The point a box or text turns around. */
export function anchorOf(shape: BoxShape | TextShape): Point {
  return shape.type === "text" ? [shape.x, shape.y] : [shape.x + shape.w / 2, shape.y + shape.h / 2];
}

export function rotatePoint([x, y]: Point, degrees: number, [cx, cy]: Point): Point {
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return [round(cx + (x - cx) * cos - (y - cy) * sin), round(cy + (x - cx) * sin + (y - cy) * cos)];
}

export function cornersOf(b: Bounds): Point[] {
  return [
    [b.x, b.y],
    [b.x + b.w, b.y],
    [b.x + b.w, b.y + b.h],
    [b.x, b.y + b.h]
  ];
}

/** The upright box around a shape as it looks (rotation included). */
export function boundsOf(shape: Shape, measure: Measure = roughMeasure): Bounds {
  const local = localBounds(shape, measure);
  const degrees = rotationOf(shape);
  if (!degrees || (shape.type !== "rect" && shape.type !== "ellipse" && shape.type !== "text")) return local;
  const anchor = anchorOf(shape);
  return boundsOfPoints(cornersOf(local).map((p) => rotatePoint(p, degrees, anchor)));
}

/** Between -180 (excluded) and 180; undefined when upright, so it isn't saved. */
function normalAngle(degrees: number): number | undefined {
  return round(180 - ((((180 - degrees) % 360) + 360) % 360)) || undefined;
}

/**
 * Turns a shape around `pivot`. Boxes and text remember their angle; lines, drawings and paths
 * have their points moved.
 */
export function rotate(shape: Shape, degrees: number, pivot: Point): Shape {
  const turn = (p: Point) => rotatePoint(p, degrees, pivot);
  switch (shape.type) {
    case "line":
    case "arrow":
      return { ...shape, a: turn(shape.a), b: turn(shape.b) };
    case "pen":
      return { ...shape, points: shape.points.map(turn) };
    case "path":
      return { ...shape, nodes: mapNodes(shape.nodes, turn) };
    case "text": {
      const [x, y] = turn([shape.x, shape.y]);
      return { ...shape, x, y, rotation: normalAngle(rotationOf(shape) + degrees) };
    }
    default: {
      const [cx, cy] = turn(anchorOf(shape));
      return {
        ...shape,
        x: round(cx - shape.w / 2),
        y: round(cy - shape.h / 2),
        rotation: normalAngle(rotationOf(shape) + degrees)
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
    case "path":
      return { ...shape, nodes: mapNodes(shape.nodes, move) };
    default:
      return { ...shape, x: round(shape.x + dx), y: round(shape.y + dy) };
  }
}

/** Stretches a rectangle, circle, drawing or path from its bounds `from` to the box `to`. */
export function resize(shape: Shape, from: Bounds, to: Bounds): Shape {
  if (shape.type === "rect" || shape.type === "ellipse") {
    return { ...shape, x: round(to.x), y: round(to.y), w: round(to.w), h: round(to.h) };
  }
  const sx = from.w ? to.w / from.w : 1;
  const sy = from.h ? to.h / from.h : 1;
  const stretch = ([x, y]: Point): Point => [round(to.x + (x - from.x) * sx), round(to.y + (y - from.y) * sy)];
  if (shape.type === "pen") return { ...shape, points: shape.points.map(stretch) };
  if (shape.type === "path") return { ...shape, nodes: mapNodes(shape.nodes, stretch) };
  return shape;
}

/** A resize handle: -1 left/top, 0 middle, 1 right/bottom. */
export type Side = -1 | 0 | 1;

/** Drags a side or corner of the selection box to `to`. The opposite one stays where it is on screen. */
export function resizeByHandle(shape: Shape, sx: Side, sy: Side, to: Point, keepProportions: boolean): Shape {
  const bounds = localBounds(shape);
  const degrees = shape.type === "rect" || shape.type === "ellipse" ? rotationOf(shape) : 0;
  const centre: Point = [bounds.x + bounds.w / 2, bounds.y + bounds.h / 2];
  const at = degrees ? rotatePoint(to, -degrees, centre) : to;
  let a: Point = [bounds.x, bounds.y];
  let b: Point = [bounds.x + bounds.w, bounds.y + bounds.h];
  if (sx === -1) a = [at[0], a[1]];
  if (sx === 1) b = [at[0], b[1]];
  if (sy === -1) a = [a[0], at[1]];
  if (sy === 1) b = [b[0], at[1]];
  let box = boxBetween(a, b);
  if (keepProportions && sx && sy && bounds.w && bounds.h) {
    const k = Math.max(box.w / bounds.w, box.h / bounds.h);
    const corner: Point = [sx === 1 ? bounds.x : bounds.x + bounds.w, sy === 1 ? bounds.y : bounds.y + bounds.h];
    box = boxBetween(corner, [corner[0] + sx * bounds.w * k, corner[1] + sy * bounds.h * k]);
  }
  if (degrees) {
    // A turned box turns around its new centre: move it so the fixed side doesn't drift.
    const [cx, cy] = rotatePoint([box.x + box.w / 2, box.y + box.h / 2], degrees, centre);
    box = { ...box, x: cx - box.w / 2, y: cy - box.h / 2 };
  }
  return resize(shape, bounds, box);
}

/** Distance from the circle's quarter points to their curve handles, per radius. */
const KAPPA = 0.5523;

/** A shape as an editable path, or null for those edited another way (lines, arrows, text, dots). */
export function toPath(shape: Shape): PathShape | null {
  const { id, stroke, fill, width, opacity, size, hidden, group } = shape;
  const kept = { ...(hidden ? { hidden } : {}), ...(group ? { group } : {}) };
  const base = { id, stroke, fill, width, opacity, size, ...kept, type: "path" as const };
  if (shape.type === "path") return shape;
  if (shape.type === "pen") {
    return shape.points.length > 1 ? { ...base, closed: false, nodes: shape.points.map((p) => ({ p })) } : null;
  }
  if (shape.type !== "rect" && shape.type !== "ellipse") return null;
  const { x, y, w, h } = shape;
  let nodes: PathNode[];
  if (shape.type === "rect") nodes = cornersOf(shape).map((p) => ({ p }));
  else {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const kx = (w / 2) * KAPPA;
    const ky = (h / 2) * KAPPA;
    nodes = [
      { p: [cx, y], in: [cx - kx, y], out: [cx + kx, y] },
      { p: [x + w, cy], in: [x + w, cy - ky], out: [x + w, cy + ky] },
      { p: [cx, y + h], in: [cx + kx, y + h], out: [cx - kx, y + h] },
      { p: [x, cy], in: [x, cy + ky], out: [x, cy - ky] }
    ];
  }
  const degrees = rotationOf(shape);
  const anchor = anchorOf(shape);
  return { ...base, closed: true, nodes: mapNodes(nodes, (p) => rotatePoint(p, degrees, anchor)) };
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

/** Whether a point is inside a rectangle, circle or closed path, filled or not. */
export function contains(shape: Shape, point: Point): boolean {
  if (shape.type === "rect" || shape.type === "ellipse") {
    const centre = anchorOf(shape);
    const [x, y] = rotatePoint(point, -rotationOf(shape), centre);
    const dx = (x - centre[0]) / (shape.w / 2);
    const dy = (y - centre[1]) / (shape.h / 2);
    return shape.type === "rect" ? Math.abs(dx) <= 1 && Math.abs(dy) <= 1 : dx * dx + dy * dy <= 1;
  }
  if (shape.type !== "path" || !shape.closed) return false;
  // Count the edges crossed going right from the point, with curves cut into short pieces.
  const outline = segmentsOf(shape.nodes, true).flatMap((s) =>
    s.curved ? Array.from({ length: 16 }, (_, i) => pointOn(s, i / 16)) : [s.from]
  );
  let inside = false;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length]!;
    if (ay > point[1] !== by > point[1] && point[0] < ax + ((point[1] - ay) / (by - ay)) * (bx - ax)) inside = !inside;
  });
  return inside;
}
