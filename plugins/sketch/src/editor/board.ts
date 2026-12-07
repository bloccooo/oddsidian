// The canvas: draws the sketch and the selection, and turns the pointer into shapes, moves,
// resizes and text.
import { simplify } from "@oddsidian/shared/simplify";
import { FONT, backgroundOf, geometryOf, nodeOf } from "../sketch/file";
import {
  type Bounds,
  CANVAS_WIDTH,
  DEFAULT_STYLE,
  type Point,
  type Shape,
  type TextShape,
  TEXT_LINE_HEIGHT,
  boundsOf,
  boxBetween,
  canvasHeight,
  intersects,
  newId,
  resize,
  round,
  snapAngle,
  squareCorner,
  translate,
  unionBounds
} from "../sketch/model";
import { appendNode, measureText, svgEl } from "./dom";
import type { EditorState } from "./state";

/** A resize handle: -1 left/top, 0 middle, 1 right/bottom. */
type Side = -1 | 0 | 1;
type Handle = { kind: "box"; sx: Side; sy: Side } | { kind: "end"; end: "a" | "b" };

type Drag = { pointer: number; from: Point; moved: boolean } & (
  | { kind: "draw"; shape: Shape; points: Point[] }
  | { kind: "move"; shapes: Shape[]; ids: Set<string> }
  | { kind: "resize"; shape: Shape; bounds: Bounds; handle: Handle }
  | { kind: "marquee"; keep: Set<string> }
);

/** Screen pixels of the handles and of the margin that catches clicks on thin lines. */
const HANDLE = 8;
const GRAB = 12;

export class Board {
  private readonly svg: SVGSVGElement;
  private readonly sheet: SVGGElement;
  private readonly shapesG: SVGGElement;
  private readonly overlay: SVGGElement;
  private readonly holder: HTMLElement;
  private readonly observer: ResizeObserver;
  /** Screen pixels per canvas unit. */
  private scale = 1;
  private drag: Drag | null = null;
  private marquee: Bounds | null = null;
  private textInput: { el: HTMLTextAreaElement; shape: TextShape; isNew: boolean } | null = null;

  constructor(
    private readonly area: HTMLElement,
    private readonly state: EditorState
  ) {
    this.holder = area.createDiv({ cls: "odd-sketch-holder" });
    this.svg = svgEl(this.holder, "svg", { class: "odd-sketch-board" });
    this.sheet = svgEl(this.svg, "g");
    this.shapesG = svgEl(this.svg, "g");
    this.overlay = svgEl(this.svg, "g", { class: "odd-sketch-overlay" });
    this.svg.addEventListener("pointerdown", (e) => this.down(e));
    this.svg.addEventListener("pointermove", (e) => this.move(e));
    this.svg.addEventListener("pointerup", (e) => this.up(e));
    this.svg.addEventListener("pointercancel", () => this.cancel());
    this.svg.addEventListener("dblclick", (e) => this.doubleClick(e));
    this.observer = new ResizeObserver(() => this.render());
    this.observer.observe(area);
  }

  destroy() {
    this.observer.disconnect();
  }

  // ------------------------------------------------------------ drawing the board

  render() {
    const height = canvasHeight(this.state.sketch.ratio);
    const style = getComputedStyle(this.area);
    const w = this.area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const h = this.area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    if (w <= 0 || h <= 0) return;
    this.scale = Math.min(w / CANVAS_WIDTH, h / height);
    this.svg.setAttribute("viewBox", `0 0 ${CANVAS_WIDTH} ${height}`);
    this.svg.setAttribute("width", String(CANVAS_WIDTH * this.scale));
    this.svg.setAttribute("height", String(height * this.scale));
    this.svg.dataset.tool = this.state.tool;

    this.sheet.replaceChildren();
    appendNode(this.sheet, backgroundOf(height));
    this.renderShapes();
    this.renderOverlay();
    this.placeTextInput();
  }

  private renderShapes() {
    this.shapesG.replaceChildren();
    const live = this.drag?.kind === "draw" ? [this.drag.shape] : [];
    for (const shape of [...this.state.sketch.shapes, ...live]) {
      if (shape.hidden || shape.id === this.textInput?.shape.id) continue;
      const g = svgEl(this.shapesG, "g", { "data-id": shape.id, class: "odd-sketch-shape" });
      appendNode(g, nodeOf(shape));
      // Something wider (or, for text, the whole box) to click on.
      if (shape.type === "text") {
        const b = boundsOf(shape, measureText);
        svgEl(g, "rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: "transparent", "pointer-events": "all" });
      } else {
        const hit = appendNode(g, geometryOf(shape));
        const filled = "fill" in shape && shape.fill && shape.type !== "line" && shape.type !== "arrow";
        hit.setAttribute("fill", "none");
        hit.setAttribute("stroke", "transparent");
        hit.setAttribute("stroke-width", String(Math.max(shape.width, GRAB / this.scale)));
        hit.setAttribute("pointer-events", filled ? "all" : "stroke");
      }
    }
  }

  private renderOverlay() {
    this.overlay.replaceChildren();
    const selected = this.state.selected().filter((s) => !s.hidden);
    const px = 1 / this.scale;
    const outline = (b: Bounds, cls: string) =>
      svgEl(this.overlay, "rect", {
        class: cls,
        x: b.x,
        y: b.y,
        width: b.w,
        height: b.h,
        "stroke-width": px
      });
    if (this.marquee) outline(this.marquee, "odd-sketch-marquee");
    if (!selected.length || this.textInput) return;

    const single = selected.length === 1 ? selected[0]! : null;
    if (single?.type === "line" || single?.type === "arrow") {
      this.handleDot(single.a, "a");
      this.handleDot(single.b, "b");
      return;
    }
    const bounds = unionBounds(selected.map((s) => boundsOf(s, measureText)))!;
    outline(bounds, "odd-sketch-outline");
    if (!single || single.type === "text") return;
    const sides: Side[] = [-1, 0, 1];
    for (const sx of sides) {
      for (const sy of sides) {
        if (!sx && !sy) continue;
        const size = HANDLE * px;
        const el = svgEl(this.overlay, "rect", {
          class: "odd-sketch-handle",
          x: bounds.x + ((sx + 1) / 2) * bounds.w - size / 2,
          y: bounds.y + ((sy + 1) / 2) * bounds.h - size / 2,
          width: size,
          height: size,
          "stroke-width": px,
          "data-sx": sx,
          "data-sy": sy
        });
        el.style.cursor = !sx ? "ns-resize" : !sy ? "ew-resize" : sx === sy ? "nwse-resize" : "nesw-resize";
      }
    }
  }

  private handleDot([x, y]: Point, end: "a" | "b") {
    svgEl(this.overlay, "circle", {
      class: "odd-sketch-handle",
      cx: x,
      cy: y,
      r: (HANDLE / 2 + 1) / this.scale,
      "stroke-width": 1 / this.scale,
      "data-end": end
    });
  }

  // ------------------------------------------------------------ pointer

  private pointOf(e: MouseEvent): Point {
    const r = this.svg.getBoundingClientRect();
    return [round((e.clientX - r.left) / this.scale), round((e.clientY - r.top) / this.scale)];
  }

  private shapeAt(target: EventTarget | null): Shape | null {
    const id = (target as Element | null)?.closest("[data-id]")?.getAttribute("data-id");
    return this.state.sketch.shapes.find((s) => s.id === id) ?? null;
  }

  private handleAt(target: EventTarget | null): Handle | null {
    const el = target as SVGElement | null;
    if (!el?.classList.contains("odd-sketch-handle")) return null;
    const end = el.dataset.end;
    if (end === "a" || end === "b") return { kind: "end", end };
    return { kind: "box", sx: Number(el.dataset.sx) as Side, sy: Number(el.dataset.sy) as Side };
  }

  private down(e: PointerEvent) {
    if (e.button !== 0 || this.drag) return;
    e.preventDefault();
    // preventDefault leaves the focus on a dropdown or field, which would swallow the shortcuts.
    this.area.closest<HTMLElement>(".modal")?.focus();
    if (this.textInput) {
      this.commitText();
      return;
    }
    const from = this.pointOf(e);
    const base = { pointer: e.pointerId, from, moved: false };
    const { state } = this;

    const handle = this.handleAt(e.target);
    const selected = state.selected();
    if (handle && selected.length === 1) {
      const shape = selected[0]!;
      this.drag = { ...base, kind: "resize", shape, bounds: boundsOf(shape, measureText), handle };
    } else if (state.tool === "select") {
      this.grab(e, base);
    } else if (state.tool === "text") {
      const under = this.shapeAt(e.target);
      this.openText(under?.type === "text" ? under : this.newText(from), under?.type !== "text");
      return;
    } else {
      this.drag = { ...base, kind: "draw", shape: this.newShape(from), points: [from] };
    }
    this.svg.setPointerCapture(e.pointerId);
    this.render();
  }

  /** Select tool: pick what's under the pointer and move it, or draw a selection box. */
  private grab(e: PointerEvent, base: { pointer: number; from: Point; moved: boolean }) {
    const { state } = this;
    const shape = this.shapeAt(e.target);
    if (!shape) {
      const keep = new Set(e.shiftKey ? state.selection : []);
      state.select(keep);
      this.drag = { ...base, kind: "marquee", keep };
      return;
    }
    if (e.shiftKey) {
      state.toggleSelected(shape.id);
      return;
    }
    if (!state.selection.has(shape.id)) state.select([shape.id]);
    this.drag = { ...base, kind: "move", shapes: state.sketch.shapes, ids: new Set(state.selection) };
  }

  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    const to = this.pointOf(e);
    // A click with a shaky hand isn't a move.
    if (!d.moved && Math.hypot(to[0] - d.from[0], to[1] - d.from[1]) * this.scale < 3 && d.kind !== "draw") return;
    d.moved = true;

    if (d.kind === "draw") {
      if (d.shape.type === "pen") {
        const events = e.getCoalescedEvents?.() ?? [];
        for (const ev of events.length ? events : [e]) d.points.push(this.pointOf(ev));
        d.shape = { ...d.shape, points: d.points };
      } else if (d.shape.type === "line" || d.shape.type === "arrow") {
        d.shape = { ...d.shape, b: e.shiftKey ? snapAngle(d.from, to) : to };
      } else if (d.shape.type === "rect" || d.shape.type === "ellipse") {
        d.shape = { ...d.shape, ...boxBetween(d.from, e.shiftKey ? squareCorner(d.from, to) : to) };
      }
      this.renderShapes();
    } else if (d.kind === "move") {
      const dx = to[0] - d.from[0];
      const dy = to[1] - d.from[1];
      this.state.previewShapes(d.shapes.map((s) => (d.ids.has(s.id) ? translate(s, dx, dy) : s)));
    } else if (d.kind === "resize") {
      const next = this.resized(d, to, e.shiftKey);
      this.state.previewShapes(this.state.sketch.shapes.map((s) => (s.id === next.id ? next : s)));
    } else {
      this.marquee = boxBetween(d.from, to);
      const inside = this.state.sketch.shapes
        .filter((s) => !s.hidden && intersects(this.marquee!, boundsOf(s, measureText)))
        .map((s) => s.id);
      this.state.select([...d.keep, ...inside]);
    }
  }

  private resized(d: Extract<Drag, { kind: "resize" }>, to: Point, shift: boolean): Shape {
    const { shape, bounds, handle } = d;
    if (handle.kind === "end") {
      if (shape.type !== "line" && shape.type !== "arrow") return shape;
      const other = handle.end === "a" ? shape.b : shape.a;
      return { ...shape, [handle.end]: shift ? snapAngle(other, to) : to };
    }
    // The opposite side stays put.
    let a: Point = [bounds.x, bounds.y];
    let b: Point = [bounds.x + bounds.w, bounds.y + bounds.h];
    if (handle.sx === -1) a = [to[0], a[1]];
    if (handle.sx === 1) b = [to[0], b[1]];
    if (handle.sy === -1) a = [a[0], to[1]];
    if (handle.sy === 1) b = [b[0], to[1]];
    let box = boxBetween(a, b);
    if (shift && handle.sx && handle.sy && bounds.w && bounds.h) {
      // Shift on a corner keeps the proportions.
      const k = Math.max(box.w / bounds.w, box.h / bounds.h);
      const corner: Point = [
        handle.sx === 1 ? bounds.x : bounds.x + bounds.w,
        handle.sy === 1 ? bounds.y : bounds.y + bounds.h
      ];
      box = boxBetween(corner, [corner[0] + handle.sx * bounds.w * k, corner[1] + handle.sy * bounds.h * k]);
    }
    return resize(shape, bounds, box);
  }

  private up(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    this.marquee = null;
    if (d.kind === "draw") this.finishDraw(d);
    else if (d.kind === "marquee") this.render();
    else this.state.commit();
  }

  private finishDraw(d: Extract<Drag, { kind: "draw" }>) {
    let shape = d.shape;
    if (shape.type === "pen") {
      shape = { ...shape, points: simplify(d.points, 1.2) };
    } else {
      const b = boundsOf(shape);
      // A click without dragging: nothing.
      if (Math.max(b.w, b.h) * this.scale < 4) return this.render();
    }
    this.state.add(shape);
    // Pencil keeps drawing; other shapes get selected, ready to adjust.
    if (shape.type !== "pen") {
      this.state.tool = "select";
      this.state.select([shape.id]);
    }
  }

  /** Drops what the pointer is doing (Esc). */
  cancel(): boolean {
    if (!this.drag) return false;
    this.drag = null;
    this.marquee = null;
    this.state.revert();
    this.render();
    return true;
  }

  private newShape(at: Point): Shape {
    const { tool, style } = this.state;
    const outlined = tool === "pen" || tool === "line" || tool === "arrow" || !style.fill;
    const base = { ...style, id: newId(), stroke: style.stroke ?? (outlined ? DEFAULT_STYLE.stroke : null) };
    if (tool === "pen") return { ...base, type: "pen", fill: null, points: [at] };
    if (tool === "line" || tool === "arrow") return { ...base, type: tool, a: at, b: at };
    return { ...base, type: tool === "ellipse" ? "ellipse" : "rect", x: at[0], y: at[1], w: 0, h: 0 };
  }

  // ------------------------------------------------------------ text

  private newText(at: Point): TextShape {
    const { style } = this.state;
    return {
      ...style,
      // Text needs a colour to be seen.
      stroke: style.stroke ?? DEFAULT_STYLE.stroke,
      id: newId(),
      type: "text",
      x: at[0],
      y: round(at[1] - (style.size * TEXT_LINE_HEIGHT) / 2),
      text: ""
    };
  }

  private doubleClick(e: MouseEvent) {
    const shape = this.shapeAt(this.svg.ownerDocument.elementFromPoint(e.clientX, e.clientY));
    if (shape?.type === "text" && this.state.tool === "select") this.openText(shape, false);
  }

  private openText(shape: TextShape, isNew: boolean) {
    const el = this.holder.createEl("textarea", { cls: "odd-sketch-text", attr: { wrap: "off", rows: "1" } });
    el.value = shape.text;
    this.textInput = { el, shape, isNew };
    el.addEventListener("input", () => this.placeTextInput());
    el.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        this.commitText();
      }
    });
    this.render();
    window.setTimeout(() => el.focus(), 0);
  }

  private placeTextInput() {
    const input = this.textInput;
    if (!input) return;
    const { el, shape } = input;
    const size = shape.size * this.scale;
    const lines = el.value.split("\n");
    const width = Math.max(...lines.map((l) => measureText(l, size)), size * 4);
    const board = this.svg.getBoundingClientRect();
    const holder = this.holder.getBoundingClientRect();
    el.style.left = `${board.left - holder.left + shape.x * this.scale}px`;
    el.style.top = `${board.top - holder.top + shape.y * this.scale}px`;
    el.style.width = `${width + size}px`;
    el.style.height = `${lines.length * size * TEXT_LINE_HEIGHT}px`;
    el.style.font = `${size}px/${TEXT_LINE_HEIGHT} ${FONT}`;
    el.style.color = shape.stroke ?? "#1e1e1e";
  }

  /** Keeps what's being typed. Empty text removes the shape. */
  commitText(): boolean {
    const input = this.textInput;
    if (!input) return false;
    this.textInput = null;
    const text = input.el.value.replace(/\s+$/, "");
    input.el.remove();
    const { state } = this;
    const { shape, isNew } = input;
    if (isNew) {
      if (text.trim()) {
        state.add({ ...shape, text });
        state.tool = "select";
        state.select([shape.id]);
      } else this.render();
    } else if (!text.trim()) {
      state.remove(new Set([shape.id]));
    } else {
      state.commitShapes(state.sketch.shapes.map((s) => (s.id === shape.id ? { ...s, text } : s)));
    }
    return true;
  }
}
