// Making a photo of paper look scanned: even out the light, then black / midpoint / white. Pure.
import { type Pixels, createPixels } from "./warp";

export interface Levels {
  /** This input value and below become black (0–255). */
  black: number;
  /** This input value and above become white (0–255). */
  white: number;
  /** Where middle grey comes from, between black (0) and white (1). 0.5 = straight. */
  mid: number;
}

export const MIN_GAP = 10;
export const MIN_MID = 0.1;
export const MAX_MID = 0.9;

export const luminance = (r: number, g: number, b: number) => (r * 299 + g * 587 + b * 114) / 1000;

export function histogram(p: Pixels): number[] {
  const bins = new Array<number>(256).fill(0);
  for (let i = 0; i < p.data.length; i += 4) {
    bins[Math.round(luminance(p.data[i]!, p.data[i + 1]!, p.data[i + 2]!))]! += 1;
  }
  return bins;
}

/** The value below which `share` (0–1) of the pixels are. */
export function percentile(bins: number[], share: number): number {
  const target = bins.reduce((a, b) => a + b, 0) * share;
  let sum = 0;
  for (let i = 0; i < bins.length; i++) {
    sum += bins[i]!;
    if (sum > target) return i;
  }
  return bins.length - 1;
}

/**
 * A starting point: black from the darkest marks, white just under the paper's own shade (the
 * most common bright value), so paper grain turns white.
 */
export function autoLevels(p: Pixels): Levels {
  const bins = histogram(p);
  const median = percentile(bins, 0.5);
  let paper = 255;
  let most = -1;
  for (let i = median; i < 256; i++) {
    if (bins[i]! > most) {
      most = bins[i]!;
      paper = i;
    }
  }
  const white = Math.max(MIN_GAP, Math.min(250, paper - 12));
  const black = Math.max(0, Math.min(white - 60, percentile(bins, 0.005) + 8));
  return { black, white, mid: 0.5 };
}

/** Input value → output value. */
export function lookup({ black, white, mid }: Levels): Uint8ClampedArray {
  const table = new Uint8ClampedArray(256);
  const span = Math.max(1, white - black);
  const m = Math.min(MAX_MID, Math.max(MIN_MID, mid));
  const power = Math.log(0.5) / Math.log(m);
  for (let v = 0; v < 256; v++) {
    const t = Math.min(1, Math.max(0, (v - black) / span));
    table[v] = Math.round(255 * Math.pow(t, power));
  }
  return table;
}

/** With `mono`, in black and white (shades of grey). */
export function applyLevels(p: Pixels, levels: Levels, mono = false): Pixels {
  const table = lookup(levels);
  const out = createPixels(p.width, p.height);
  for (let i = 0; i < p.data.length; i += 4) {
    let r = table[p.data[i]!]!;
    let g = table[p.data[i + 1]!]!;
    let b = table[p.data[i + 2]!]!;
    if (mono) r = g = b = Math.round(luminance(r, g, b));
    out.data[i] = r;
    out.data[i + 1] = g;
    out.data[i + 2] = b;
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * Estimates the bare paper's colour everywhere (the bright pixels of each small tile, spread to
 * the neighbours so ink doesn't count), then divides the picture by it: shadows, uneven lamps
 * and the camera's colour cast go away.
 */
export function removeShadows(p: Pixels): Pixels {
  const tile = Math.max(8, Math.round(Math.max(p.width, p.height) / 40));
  const cols = Math.ceil(p.width / tile);
  const rows = Math.ceil(p.height / tile);
  const channels = [0, 1, 2].map((c) => smooth(spread(paperGrid(p, c, tile, cols, rows), cols, rows), cols, rows));

  const out = createPixels(p.width, p.height);
  for (let y = 0; y < p.height; y++) {
    const gy = Math.min(rows - 1, Math.max(0, y / tile - 0.5));
    const y0 = Math.floor(gy);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fy = gy - y0;
    for (let x = 0; x < p.width; x++) {
      const gx = Math.min(cols - 1, Math.max(0, x / tile - 0.5));
      const x0 = Math.floor(gx);
      const x1 = Math.min(cols - 1, x0 + 1);
      const fx = gx - x0;
      const i = (y * p.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const g = channels[c]!;
        const top = g[y0 * cols + x0]! * (1 - fx) + g[y0 * cols + x1]! * fx;
        const bottom = g[y1 * cols + x0]! * (1 - fx) + g[y1 * cols + x1]! * fx;
        const paper = Math.max(40, top * (1 - fy) + bottom * fy);
        // Paper lands at 240, leaving room for the white slider.
        out.data[i + c] = (p.data[i + c]! * 240) / paper;
      }
      out.data[i + 3] = 255;
    }
  }
  return out;
}

/** The 85th percentile of one channel in each tile. */
function paperGrid(p: Pixels, channel: number, tile: number, cols: number, rows: number): number[] {
  const grid = new Array<number>(cols * rows);
  const bins = new Array<number>(256);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      bins.fill(0);
      for (let y = ty * tile; y < Math.min(p.height, (ty + 1) * tile); y++) {
        for (let x = tx * tile; x < Math.min(p.width, (tx + 1) * tile); x++) {
          bins[p.data[(y * p.width + x) * 4 + channel]!]! += 1;
        }
      }
      grid[ty * cols + tx] = percentile(bins, 0.85);
    }
  }
  return grid;
}

function neighbours(grid: number[], cols: number, rows: number, combine: (v: number[]) => number): number[] {
  return grid.map((_, i) => {
    const x = i % cols;
    const y = Math.floor(i / cols);
    const around: number[] = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < cols && ny >= 0 && ny < rows) around.push(grid[ny * cols + nx]!);
      }
    }
    return combine(around);
  });
}

const spread = (grid: number[], cols: number, rows: number) => neighbours(grid, cols, rows, (v) => Math.max(...v));
const smooth = (grid: number[], cols: number, rows: number) =>
  neighbours(grid, cols, rows, (v) => v.reduce((a, b) => a + b, 0) / v.length);
