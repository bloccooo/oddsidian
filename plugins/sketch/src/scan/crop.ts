// Trimming the finished picture: a rectangle with handles, over the whole of it.
import { shownArea } from "./eraser";
import { type Pixels, createPixels } from "./warp";

/** Shares (0–1) of the picture. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WHOLE: Rect = { x: 0, y: 0, width: 1, height: 1 };

/** Never smaller than this, so the handles stay apart. */
const MIN = 0.08;

/** Which part is dragged: the whole rectangle, a side (n, e, s, w) or a corner (two letters). */
export type Grip = "move" | "n" | "e" | "s" | "w" | "nw" | "ne" | "se" | "sw";
const GRIPS: Grip[] = ["n", "e", "s", "w", "nw", "ne", "se", "sw"];

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function dragRect(r: Rect, grip: Grip, dx: number, dy: number): Rect {
  if (grip === "move") return { ...r, x: clamp(r.x + dx, 0, 1 - r.width), y: clamp(r.y + dy, 0, 1 - r.height) };
  let left = r.x;
  let top = r.y;
  let right = r.x + r.width;
  let bottom = r.y + r.height;
  if (grip.includes("w")) left = clamp(left + dx, 0, right - MIN);
  if (grip.includes("e")) right = clamp(right + dx, left + MIN, 1);
  if (grip.includes("n")) top = clamp(top + dy, 0, bottom - MIN);
  if (grip.includes("s")) bottom = clamp(bottom + dy, top + MIN, 1);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The rectangle after a quarter turn clockwise of the picture. */
export const rotateRect = (r: Rect): Rect => ({ x: 1 - r.y - r.height, y: r.x, width: r.height, height: r.width });

/** The rectangle in whole pixels of a `width` × `height` picture. */
export function inPixels(r: Rect, width: number, height: number): Rect {
  const x = Math.round(r.x * width);
  const y = Math.round(r.y * height);
  return {
    x,
    y,
    width: Math.max(1, Math.round((r.x + r.width) * width) - x),
    height: Math.max(1, Math.round((r.y + r.height) * height) - y)
  };
}

export function cropPixels(p: Pixels, r: Rect): Pixels {
  const box = inPixels(r, p.width, p.height);
  const out = createPixels(box.width, box.height);
  for (let y = 0; y < box.height; y++) {
    const from = ((box.y + y) * p.width + box.x) * 4;
    out.data.set(p.data.subarray(from, from + box.width * 4), y * box.width * 4);
  }
  return out;
}

/** Copies that part of `source` onto `target`, which takes its size. */
export function cutCanvas(source: HTMLCanvasElement, r: Rect, target = document.createElement("canvas")) {
  const box = inPixels(r, source.width, source.height);
  target.width = box.width;
  target.height = box.height;
  target.getContext("2d")!.drawImage(source, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);
  return target;
}

/** The rectangle shown over the preview while cropping. */
export class CropBox {
  private readonly el: HTMLElement;
  private rect: Rect = WHOLE;
  private readonly observer: ResizeObserver;

  constructor(
    private readonly stage: HTMLElement,
    private readonly picture: HTMLCanvasElement,
    onChange: (rect: Rect) => void
  ) {
    this.el = stage.createDiv({ cls: "odd-sketch-crop" });
    for (const grip of GRIPS) this.el.createDiv({ cls: `odd-sketch-grip is-${grip}`, attr: { "data-grip": grip } });
    this.el.hide();

    let drag: { grip: Grip; from: Rect; x: number; y: number } | null = null;
    this.el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const grip = ((e.target as HTMLElement).dataset.grip ?? "move") as Grip;
      drag = { grip, from: this.rect, x: e.clientX, y: e.clientY };
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const area = this.area();
      this.rect = dragRect(drag.from, drag.grip, (e.clientX - drag.x) / area.width, (e.clientY - drag.y) / area.height);
      this.place();
      onChange(this.rect);
    });
    const release = () => (drag = null);
    this.el.addEventListener("pointerup", release);
    this.el.addEventListener("pointercancel", release);

    this.observer = new ResizeObserver(() => this.place());
    this.observer.observe(picture);
  }

  /** Shows this rectangle, or hides the box (null). */
  show(rect: Rect | null) {
    this.stage.toggleClass("is-cropping", rect !== null);
    this.el.toggle(rect !== null);
    if (!rect) return;
    this.rect = rect;
    this.place();
  }

  destroy() {
    this.observer.disconnect();
  }

  private area() {
    return shownArea(this.picture.getBoundingClientRect(), this.picture);
  }

  private place() {
    const area = this.area();
    const stage = this.stage.getBoundingClientRect();
    this.el.setCssStyles({
      left: `${area.left - stage.left + this.rect.x * area.width}px`,
      top: `${area.top - stage.top + this.rect.y * area.height}px`,
      width: `${this.rect.width * area.width}px`,
      height: `${this.rect.height * area.height}px`
    });
  }
}
