// Crop + straighten: maps the four corners of a sheet in a photo onto a flat rectangle. Pure.
import type { Point } from "@oddsidian/shared/simplify";

export type { Point };

/** RGBA pixels, like the browser's ImageData. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Top-left, top-right, bottom-right, bottom-left, in photo pixels. */
export type Quad = [Point, Point, Point, Point];

export function createPixels(width: number, height: number): Pixels {
  return { data: new Uint8ClampedArray(width * height * 4), width, height };
}

/** Where the corner handles start: a little inside the photo. */
export function startQuad(width: number, height: number, inset = 0.15): Quad {
  const x = width * inset;
  const y = height * inset;
  return [
    [x, y],
    [width - x, y],
    [width - x, height - y],
    [x, height - y]
  ];
}

/** Size of the straightened picture: the longer of each pair of opposite sides, capped. */
export function outputSize(q: Quad, maxSide = 2560): { width: number; height: number } {
  const side = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const width = Math.max(side(q[0], q[1]), side(q[3], q[2]), 1);
  const height = Math.max(side(q[0], q[3]), side(q[1], q[2]), 1);
  const k = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Solves a small linear system (Gaussian elimination with pivoting); null if there's no answer. */
function solve(rows: number[][]): number[] | null {
  const n = rows.length;
  for (let col = 0; col < n; col++) {
    let best = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(rows[r]![col]!) > Math.abs(rows[best]![col]!)) best = r;
    if (Math.abs(rows[best]![col]!) < 1e-9) return null;
    [rows[col], rows[best]] = [rows[best]!, rows[col]!];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const k = rows[r]![col]! / rows[col]![col]!;
      for (let c = col; c <= n; c++) rows[r]![c]! -= k * rows[col]![c]!;
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

/**
 * The perspective transform taking a `width` × `height` rectangle onto the corners `q`:
 * x' = (a x + b y + c) / (g x + h y + 1), y' = (d x + e y + f) / (g x + h y + 1).
 */
export function homography(width: number, height: number, q: Quad): number[] | null {
  const from: Point[] = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height]
  ];
  const rows: number[][] = [];
  from.forEach(([x, y], i) => {
    const [u, v] = q[i]!;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  return solve(rows);
}

export function apply(m: number[], x: number, y: number): Point {
  const [a, b, c, d, e, f, g, h] = m as [number, number, number, number, number, number, number, number];
  const w = g * x + h * y + 1;
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
}

/** The part of `source` inside the corners, flattened (smooth sampling between pixels). */
export function warp(source: Pixels, q: Quad, size = outputSize(q)): Pixels {
  const out = createPixels(size.width, size.height);
  const m = homography(size.width, size.height, q);
  if (!m) return out;
  const { data, width, height } = source;
  let o = 0;
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const [u, v] = apply(m, x + 0.5, y + 0.5);
      const sx = Math.min(width - 1, Math.max(0, u - 0.5));
      const sy = Math.min(height - 1, Math.max(0, v - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(width - 1, x0 + 1);
      const y1 = Math.min(height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const p00 = (y0 * width + x0) * 4;
      const p10 = (y0 * width + x1) * 4;
      const p01 = (y1 * width + x0) * 4;
      const p11 = (y1 * width + x1) * 4;
      for (let c = 0; c < 3; c++) {
        const top = data[p00 + c]! * (1 - fx) + data[p10 + c]! * fx;
        const bottom = data[p01 + c]! * (1 - fx) + data[p11 + c]! * fx;
        out.data[o + c] = top * (1 - fy) + bottom * fy;
      }
      out.data[o + 3] = 255;
      o += 4;
    }
  }
  return out;
}

/** A quarter turn clockwise. */
export function rotate(p: Pixels): Pixels {
  const out = createPixels(p.height, p.width);
  const from = new Uint32Array(p.data.buffer, p.data.byteOffset, p.width * p.height);
  const to = new Uint32Array(out.data.buffer);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) to[x * out.width + (out.width - 1 - y)] = from[y * p.width + x]!;
  }
  return out;
}
