// The photo with four corners to drag onto the sheet of paper, and a magnifier while dragging.
import { svgEl } from "../editor/dom";
import { toCanvas } from "./canvas";
import { type Pixels, type Point, type Quad, startQuad } from "./warp";

const LOUPE = 140;
const ZOOM = 3;

export class CornerPicker {
  quad: Quad;
  private readonly photo: HTMLCanvasElement;
  private readonly outline: SVGPolygonElement;
  private readonly handles: SVGCircleElement[];
  private readonly svg: SVGSVGElement;
  private readonly loupe: HTMLCanvasElement;
  private dragging: number | null = null;
  private readonly observer: ResizeObserver;

  constructor(parent: HTMLElement, pixels: Pixels) {
    this.quad = startQuad(pixels.width, pixels.height);
    const wrap = parent.createDiv({ cls: "odd-sketch-corners" });
    const frame = wrap.createDiv({ cls: "odd-sketch-frame" });
    this.photo = toCanvas(pixels);
    frame.appendChild(this.photo);
    this.svg = svgEl(frame, "svg", { viewBox: `0 0 ${pixels.width} ${pixels.height}` });
    this.outline = svgEl(this.svg, "polygon", {});
    this.handles = this.quad.map((_, i) => {
      const dot = svgEl(this.svg, "circle", {});
      dot.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this.dragging = i;
        this.svg.setPointerCapture(e.pointerId);
        this.move(e);
      });
      return dot;
    });
    this.svg.addEventListener("pointermove", (e) => this.move(e));
    this.svg.addEventListener("pointerup", () => this.release());
    this.svg.addEventListener("pointercancel", () => this.release());
    this.loupe = frame.createEl("canvas", { cls: "odd-sketch-loupe" });
    this.loupe.width = this.loupe.height = LOUPE;
    this.loupe.hide();
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(this.svg);
    this.draw();
  }

  /** Back from the next step: the corners as they were left. */
  set(quad: Quad) {
    this.quad = [...quad];
    this.draw();
  }

  destroy() {
    this.observer.disconnect();
  }

  private move(e: PointerEvent) {
    const i = this.dragging;
    if (i === null) return;
    const r = this.svg.getBoundingClientRect();
    const { width, height } = this.photo;
    const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
    const p: Point = [
      clamp(((e.clientX - r.left) / r.width) * width, width),
      clamp(((e.clientY - r.top) / r.height) * height, height)
    ];
    this.quad[i] = p;
    this.draw();
    this.magnify(p, r.width / width);
  }

  private release() {
    this.dragging = null;
    this.loupe.hide();
  }

  private draw() {
    const shown = this.svg.getBoundingClientRect().width;
    const px = shown ? this.photo.width / shown : 1;
    this.outline.setAttribute("points", this.quad.map((p) => p.join(",")).join(" "));
    this.outline.setAttribute("stroke-width", String(2 * px));
    this.handles.forEach((dot, i) => {
      dot.setAttribute("cx", String(this.quad[i]![0]));
      dot.setAttribute("cy", String(this.quad[i]![1]));
      dot.setAttribute("r", String(9 * px));
      dot.setAttribute("stroke-width", String(2 * px));
    });
  }

  /** The photo around the corner, enlarged, in the far corner of the view. */
  private magnify([x, y]: Point, scale: number) {
    const ctx = this.loupe.getContext("2d")!;
    const side = LOUPE / ZOOM / scale;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, LOUPE, LOUPE);
    ctx.drawImage(this.photo, x - side / 2, y - side / 2, side, side, 0, 0, LOUPE, LOUPE);
    ctx.strokeStyle = "#ff3b30";
    ctx.beginPath();
    ctx.moveTo(LOUPE / 2, 0);
    ctx.lineTo(LOUPE / 2, LOUPE);
    ctx.moveTo(0, LOUPE / 2);
    ctx.lineTo(LOUPE, LOUPE / 2);
    ctx.stroke();
    this.loupe.toggleClass("is-right", x < this.photo.width / 2);
    this.loupe.show();
  }
}
