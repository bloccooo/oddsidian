// Vector paths: points joined by straight or curved (cubic bezier) segments. Pure.
import type { Point } from "@oddsidian/shared/simplify";

export interface PathNode {
  p: Point;
  /** Curve handles (absolute positions), towards the previous and the next point. None: a corner. */
  in?: Point;
  out?: Point;
}

export type HandleSide = "in" | "out";

const round = (n: number) => Math.round(n * 10) / 10;
const rounded = ([x, y]: Point): Point => [round(x), round(y)];
const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** `p` seen from `centre`, on the other side. */
export const mirror = (p: Point, centre: Point): Point => rounded([2 * centre[0] - p[0], 2 * centre[1] - p[1]]);

/** Applies a transformation to every point and handle. */
export function mapNodes(nodes: PathNode[], f: (p: Point) => Point): PathNode[] {
  return nodes.map((n) => ({
    p: f(n.p),
    ...(n.in ? { in: f(n.in) } : {}),
    ...(n.out ? { out: f(n.out) } : {})
  }));
}

export interface Segment {
  from: Point;
  c1: Point;
  c2: Point;
  to: Point;
  curved: boolean;
}

export function segmentsOf(nodes: PathNode[], closed: boolean): Segment[] {
  const count = closed && nodes.length > 1 ? nodes.length : nodes.length - 1;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const a = nodes[i]!;
    const b = nodes[(i + 1) % nodes.length]!;
    return { from: a.p, c1: a.out ?? a.p, c2: b.in ?? b.p, to: b.p, curved: Boolean(a.out || b.in) };
  });
}

export function pathData(nodes: PathNode[], closed: boolean): string {
  const at = (p: Point) => `${round(p[0])} ${round(p[1])}`;
  const first = nodes[0];
  if (!first) return "";
  const parts = [`M ${at(first.p)}`];
  for (const s of segmentsOf(nodes, closed)) {
    parts.push(s.curved ? `C ${at(s.c1)} ${at(s.c2)} ${at(s.to)}` : `L ${at(s.to)}`);
  }
  if (closed) parts.push("Z");
  return parts.join(" ");
}

export function pointOn(s: Segment, t: number): Point {
  if (!s.curved) return lerp(s.from, s.to, t);
  const u = 1 - t;
  const f = (i: 0 | 1) =>
    u * u * u * s.from[i] + 3 * u * u * t * s.c1[i] + 3 * u * t * t * s.c2[i] + t * t * t * s.to[i];
  return [f(0), f(1)];
}

/** Where along a curve it turns back, per axis: the places that can stick out of its end points. */
function turns(a: number, b: number, c: number, d: number): number[] {
  const qa = 3 * (-a + 3 * b - 3 * c + d);
  const qb = 6 * (a - 2 * b + c);
  const qc = 3 * (b - a);
  let roots: number[];
  if (Math.abs(qa) < 1e-9) roots = Math.abs(qb) < 1e-9 ? [] : [-qc / qb];
  else {
    const root = Math.sqrt(qb * qb - 4 * qa * qc);
    roots = [(-qb + root) / (2 * qa), (-qb - root) / (2 * qa)];
  }
  return roots.filter((t) => t > 0 && t < 1);
}

/** Points whose bounding box is the path's bounding box. */
export function extentPoints(nodes: PathNode[], closed: boolean): Point[] {
  const points = nodes.map((n) => n.p);
  for (const s of segmentsOf(nodes, closed)) {
    if (!s.curved) continue;
    for (const i of [0, 1] as const) {
      for (const t of turns(s.from[i], s.c1[i], s.c2[i], s.to[i])) points.push(rounded(pointOn(s, t)));
    }
  }
  return points;
}

/** The segment closest to `p`, and where on it. */
export function nearestOnPath(
  nodes: PathNode[],
  closed: boolean,
  p: Point
): { segment: number; t: number; distance: number } | null {
  let best: { segment: number; t: number; distance: number } | null = null;
  segmentsOf(nodes, closed).forEach((s, segment) => {
    const steps = 100;
    for (let i = 0; i <= steps; i++) {
      const d = distance(pointOn(s, i / steps), p);
      if (!best || d < best.distance) best = { segment, t: i / steps, distance: d };
    }
  });
  return best;
}

/** Adds a point on a segment without changing the shape of the path. */
export function insertNode(nodes: PathNode[], closed: boolean, segment: number, t: number): PathNode[] {
  const s = segmentsOf(nodes, closed)[segment];
  if (!s) return nodes;
  const out = nodes.slice();
  const next = (segment + 1) % nodes.length;
  let added: PathNode;
  if (!s.curved) added = { p: rounded(lerp(s.from, s.to, t)) };
  else {
    // De Casteljau: split the curve in two at t.
    const ab = lerp(s.from, s.c1, t);
    const bc = lerp(s.c1, s.c2, t);
    const cd = lerp(s.c2, s.to, t);
    const abc = lerp(ab, bc, t);
    const bcd = lerp(bc, cd, t);
    added = { p: rounded(lerp(abc, bcd, t)), in: rounded(abc), out: rounded(bcd) };
    out[segment] = { ...out[segment]!, out: rounded(ab) };
    out[next] = { ...out[next]!, in: rounded(cd) };
  }
  out.splice(segment + 1, 0, added);
  return out;
}

export function moveNodes(nodes: PathNode[], which: ReadonlySet<number>, dx: number, dy: number): PathNode[] {
  const move = ([x, y]: Point): Point => rounded([x + dx, y + dy]);
  return nodes.map((n, i) => (which.has(i) ? mapNodes([n], move)[0]! : n));
}

/**
 * Drags one curve handle. On a smooth point the other handle stays in line (and the same length if
 * it was); `alone` (⌥) moves just this one.
 */
export function moveHandle(node: PathNode, side: HandleSide, to: Point, alone: boolean): PathNode {
  const otherSide: HandleSide = side === "in" ? "out" : "in";
  const old = node[side];
  const other = node[otherSide];
  const moved: PathNode = { ...node, [side]: rounded(to) };
  if (alone || !old || !other) return moved;
  const a = distance(old, node.p);
  const b = distance(other, node.p);
  const length = distance(to, node.p);
  if (!a || !b || !length) return moved;
  const dot = (old[0] - node.p[0]) * (other[0] - node.p[0]) + (old[1] - node.p[1]) * (other[1] - node.p[1]);
  if (dot / (a * b) > -0.999) return moved;
  const k = (Math.abs(a - b) < 0.5 ? length : b) / length;
  moved[otherSide] = rounded([node.p[0] - (to[0] - node.p[0]) * k, node.p[1] - (to[1] - node.p[1]) * k]);
  return moved;
}

/** Turns a curved point into a corner, and a corner into a smooth curve. */
export function toggleSmooth(nodes: PathNode[], closed: boolean, index: number): PathNode[] {
  const node = nodes[index];
  if (!node) return nodes;
  const out = nodes.slice();
  if (node.in || node.out) {
    out[index] = { p: node.p };
    return out;
  }
  const neighbour = (step: -1 | 1) =>
    closed ? nodes[(index + step + nodes.length) % nodes.length] : nodes[index + step];
  const prev = neighbour(-1)?.p;
  const next = neighbour(1)?.p;
  const from = prev ?? node.p;
  const towards = next ?? node.p;
  const length = distance(from, towards);
  if (!length) return nodes;
  const dir: Point = [(towards[0] - from[0]) / length, (towards[1] - from[1]) / length];
  const along = (d: number): Point => rounded([node.p[0] + dir[0] * d, node.p[1] + dir[1] * d]);
  out[index] = {
    p: node.p,
    ...(prev ? { in: along(-distance(prev, node.p) / 3) } : {}),
    ...(next ? { out: along(distance(next, node.p) / 3) } : {})
  };
  return out;
}
