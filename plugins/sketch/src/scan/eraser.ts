// The white brush of the last step. Strokes are kept as fractions of the picture, so they fit both
// the preview and the full-size result.
import type { Point } from "./warp";

export interface Stroke {
  /** Brush width, as a share of the picture's longest side. */
  size: number;
  /** 0–1 across and down. */
  points: Point[];
}

export const BRUSH_SIZES = [
  { name: "Small", size: 0.012 },
  { name: "Medium", size: 0.03 },
  { name: "Large", size: 0.07 }
];

/** The strokes after a quarter turn clockwise of the picture. */
export const rotateStrokes = (strokes: Stroke[]): Stroke[] =>
  strokes.map((s) => ({ size: s.size, points: s.points.map(([x, y]): Point => [1 - y, x]) }));

type Box = { left: number; top: number; width: number; height: number };

/** Where a picture shown whole and centred in `box` really is, and how much it's scaled. */
export function shownArea(box: Box, picture: { width: number; height: number }): Box & { scale: number } {
  const scale = Math.min(box.width / picture.width, box.height / picture.height) || 1;
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height, scale };
}

/** Where a point of the screen falls on that picture (0–1). */
export function pointOnPicture(
  client: Point,
  box: Box,
  picture: { width: number; height: number }
): { at: Point; scale: number } {
  const area = shownArea(box, picture);
  return { at: [(client[0] - area.left) / area.width, (client[1] - area.top) / area.height], scale: area.scale };
}

export function paintStrokes(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const ctx = canvas.getContext("2d")!;
  const { width, height } = canvas;
  ctx.strokeStyle = "#ffffff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const { size, points } of strokes) {
    const first = points[0];
    if (!first) continue;
    ctx.lineWidth = size * Math.max(width, height);
    ctx.beginPath();
    ctx.moveTo(first[0] * width, first[1] * height);
    // A single click is a dot: a line back to where it started.
    for (const [x, y] of points.length > 1 ? points.slice(1) : points) ctx.lineTo(x * width, y * height);
    ctx.stroke();
  }
}
