// Last step: levels, shadows, black and white, rotation, cropping and a white brush to erase.
import { setIcon } from "obsidian";
import { toCanvas } from "./canvas";
import { CropBox, type Rect, WHOLE, cropPixels, cutCanvas, rotateRect } from "./crop";
import { BRUSH_SIZES, type Stroke, paintStrokes, pointOnPicture, rotateStrokes } from "./eraser";
import { type Levels, applyLevels, autoLevels, histogram, removeShadows } from "./levels";
import { LevelsBar } from "./levels-bar";
import { type Pixels, type Point, type Quad, outputSize, rotate, warp } from "./warp";

/** Longest side of the picture that follows the controls. */
const PREVIEW_SIDE = 1100;

/** What was decided about one photo. Kept while going back to the corners. */
export interface Edits {
  turns: number;
  shadows: boolean;
  mono: boolean;
  /** The part kept, of the turned picture. */
  crop: Rect;
  /** On the turned picture, before cropping. */
  strokes: Stroke[];
}

export const newEdits = (): Edits => ({ turns: 0, shadows: true, mono: false, crop: WHOLE, strokes: [] });

export class AdjustStep {
  private levels: Levels = { black: 0, white: 255, mid: 0.5 };
  /** The straightened preview, before levels. */
  private flat!: Pixels;
  private frame = 0;
  private erasing = false;
  /** While true the whole picture shows, with the crop rectangle over it. */
  cropping = false;
  /** The whole picture with levels and erasing; the preview shows a part of it. */
  private readonly full = document.createElement("canvas");
  private readonly cropBox: CropBox;
  private setCropButton!: (on: boolean) => void;
  private setEraserButton!: (on: boolean) => void;
  private size = BRUSH_SIZES[1]!.size;
  private drawing: Stroke | null = null;
  private readonly preview: HTMLCanvasElement;
  private readonly brush: HTMLElement;
  private readonly bar: LevelsBar;
  private undoButton!: HTMLButtonElement;
  private sizes!: HTMLElement;

  constructor(
    stage: HTMLElement,
    controls: HTMLElement,
    private readonly photo: Pixels,
    private readonly quad: Quad,
    private readonly edits: Edits,
    /** Gives the keyboard back to the window after a click, so Enter inserts. */
    private readonly refocus: () => void
  ) {
    this.preview = stage.createEl("canvas");
    this.brush = stage.createDiv({ cls: "odd-sketch-brush" });
    this.brush.hide();
    this.cropBox = new CropBox(stage, this.preview, (rect) => (this.edits.crop = rect));
    this.button(controls, "", "Automatic levels", () => this.rebuild()).setText("Auto");
    this.bar = new LevelsBar(controls, (levels) => {
      this.levels = levels;
      this.redraw();
    });
    this.addButtons(controls);
    this.listen();
    this.rebuild();
  }

  destroy() {
    window.cancelAnimationFrame(this.frame);
    this.cropBox.destroy();
  }

  undo() {
    if (!this.edits.strokes.pop()) return;
    this.undoButton.disabled = this.edits.strokes.length === 0;
    this.redraw();
  }

  /** The finished picture, with its longest side at most `maxSide`. */
  render(maxSide: number): HTMLCanvasElement {
    const { crop, mono, strokes } = this.edits;
    // Work larger when cropping, so what's kept still gets `maxSide`.
    const whole = this.process(Math.round(maxSide / Math.max(crop.width, crop.height)));
    const canvas = toCanvas(applyLevels(whole, this.levels, mono));
    paintStrokes(canvas, strokes);
    return cutCanvas(canvas, crop);
  }

  setCropping(on: boolean) {
    this.cropping = on;
    this.setCropButton(on);
    if (on) this.setErasing(false);
    // Levels stay as they are; the histogram (and Auto) look at what's kept.
    else this.bar.show(this.levels, histogram(this.kept()));
    this.show();
  }

  private setErasing(on: boolean) {
    this.erasing = on;
    this.setEraserButton(on);
    this.sizes.toggle(on);
    this.preview.toggleClass("is-erasing", on);
    if (!on) this.brush.hide();
  }

  private kept(): Pixels {
    return cropPixels(this.flat, this.edits.crop);
  }

  private button(parent: HTMLElement, icon: string, label: string, action: () => void): HTMLButtonElement {
    const el = parent.createEl("button", { attr: { "aria-label": label } });
    if (icon) {
      el.addClass("clickable-icon");
      setIcon(el, icon);
    }
    el.onclick = () => {
      action();
      this.refocus();
    };
    return el;
  }

  /** An on / off icon button. Returns how to show it on or off from elsewhere. */
  private toggle(parent: HTMLElement, icon: string, label: string, on: boolean, action: (on: boolean) => void) {
    const el = this.button(parent, icon, label, () => {
      show(!on);
      action(on);
    });
    const show = (value: boolean) => {
      on = value;
      el.toggleClass("is-active", on);
      el.setAttribute("aria-pressed", String(on));
    };
    show(on);
    return show;
  }

  private addButtons(controls: HTMLElement) {
    const group = controls.createDiv({ cls: "odd-sketch-options" });
    this.toggle(group, "sun", "Remove shadows", this.edits.shadows, (on) => {
      this.edits.shadows = on;
      this.rebuild();
    });
    this.toggle(group, "contrast", "Black and white", this.edits.mono, (on) => {
      this.edits.mono = on;
      this.redraw();
    });
    this.button(group, "rotate-cw", "Rotate", () => {
      this.edits.turns = (this.edits.turns + 1) % 4;
      this.edits.strokes = rotateStrokes(this.edits.strokes);
      this.edits.crop = rotateRect(this.edits.crop);
      this.rebuild();
    });
    this.setCropButton = this.toggle(group, "crop", "Crop", false, (on) => this.setCropping(on));
    group.createDiv({ cls: "odd-sketch-separator" });

    this.setEraserButton = this.toggle(group, "eraser", "Erase with a white brush", false, (on) => {
      if (on && this.cropping) this.setCropping(false);
      this.setErasing(on);
    });
    const sizes = (this.sizes = group.createDiv({ cls: "odd-sketch-options" }));
    const dots = BRUSH_SIZES.map((b, i) => {
      const dot = this.button(sizes, "circle", `${b.name} brush`, () => {
        this.size = b.size;
        dots.forEach((d) => d.toggleClass("is-active", d === dot));
      });
      dot.addClass(`odd-sketch-dot-${i}`);
      dot.toggleClass("is-active", b.size === this.size);
      return dot;
    });
    sizes.hide();
    this.undoButton = this.button(group, "undo-2", "Undo erasing", () => this.undo());
    this.undoButton.disabled = this.edits.strokes.length === 0;
  }

  private listen() {
    const el = this.preview;
    const at = (e: PointerEvent) => {
      const shown = pointOnPicture([e.clientX, e.clientY], el.getBoundingClientRect(), el);
      const { x, y, width, height } = this.edits.crop;
      const whole: Point = [x + shown.at[0] * width, y + shown.at[1] * height];
      return { at: whole, scale: shown.scale };
    };
    /** The ring showing what the brush will cover. */
    const follow = (e: PointerEvent) => {
      if (!this.erasing) return;
      const side = this.size * Math.max(this.full.width, this.full.height) * at(e).scale;
      const stage = el.parentElement!.getBoundingClientRect();
      this.brush.setCssStyles({
        width: `${side}px`,
        height: `${side}px`,
        left: `${e.clientX - stage.left - side / 2}px`,
        top: `${e.clientY - stage.top - side / 2}px`
      });
      this.brush.show();
    };
    el.addEventListener("pointerdown", (e) => {
      if (!this.erasing || e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      this.drawing = { size: this.size, points: [at(e).at] };
      this.edits.strokes.push(this.drawing);
      this.undoButton.disabled = false;
      paintStrokes(this.full, [this.drawing]);
      this.show();
    });
    el.addEventListener("pointermove", (e) => {
      follow(e);
      if (!this.drawing) return;
      const last = this.drawing.points.at(-1)!;
      const next = at(e).at;
      this.drawing.points.push(next);
      // Only the new bit: redrawing the whole picture would lag behind the pointer.
      paintStrokes(this.full, [{ size: this.drawing.size, points: [last, next] }]);
      this.show();
    });
    const release = () => (this.drawing = null);
    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("pointerleave", () => this.brush.hide());
  }

  /** After straightening, rotating or toggling shadows: new base picture, new automatic levels. */
  private rebuild() {
    this.flat = this.process(PREVIEW_SIDE);
    const kept = this.kept();
    this.levels = autoLevels(kept);
    this.bar.show(this.levels, histogram(kept));
    this.redraw();
  }

  private redraw() {
    window.cancelAnimationFrame(this.frame);
    this.frame = window.requestAnimationFrame(() => {
      toCanvas(applyLevels(this.flat, this.levels, this.edits.mono), this.full);
      paintStrokes(this.full, this.edits.strokes);
      this.show();
    });
  }

  private show() {
    // Nothing to show before the first redraw.
    if (!this.full.width) return;
    cutCanvas(this.full, this.cropping ? WHOLE : this.edits.crop, this.preview);
    this.cropBox.show(this.cropping ? this.edits.crop : null);
  }

  /** Straightened, turned and (if asked) shadow-free. */
  private process(maxSide: number): Pixels {
    let out = warp(this.photo, this.quad, outputSize(this.quad, maxSide));
    for (let i = 0; i < this.edits.turns; i++) out = rotate(out);
    return this.edits.shadows ? removeShadows(out) : out;
  }
}
