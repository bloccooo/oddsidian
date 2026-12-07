// The canvas: draws the sketch and turns the pointer into shapes, moves, resizes, rotations,
// paths, point edits and text.
import { simplify } from "@oddsidian/shared/simplify";
import { backgroundOf, geometryOf, nodeOf, turnOf } from "../sketch/file";
import {
  type Bounds,
  CANVAS_WIDTH,
  DEFAULT_STYLE,
  type PathShape,
  type Point,
  type Shape,
  type Side,
  type TextShape,
  TEXT_LINE_HEIGHT,
  boundsOf,
  boxBetween,
  canvasHeight,
  contains,
  intersects,
  localBounds,
  newId,
  resizeByHandle,
  rotate,
  rotationOf,
  round,
  snapAngle,
  squareCorner,
  translate,
  unionBounds
} from "../sketch/model";
import { withGroups } from "../sketch/groups";
import {
  type HandleSide,
  distance,
  insertNode,
  mirror,
  moveHandle,
  moveNodes,
  nearestOnPath,
  toggleSmooth
} from "../sketch/path";
import { appendNode, measureText, svgEl } from "./dom";
import { renderOverlay } from "./overlay";
import type { EditorState } from "./state";
import { TextInput } from "./text-input";

type DragBase = { pointer: number; from: Point; moved: boolean };

type Drag = DragBase &
  (
    | { kind: "draw"; shape: Shape; points: Point[] }
    | { kind: "move"; shapes: Shape[]; ids: Set<string> }
    | { kind: "resize"; shape: Shape; sx: Side; sy: Side }
    | { kind: "end"; shape: Shape; end: "a" | "b" }
    | { kind: "rotate"; shapes: Shape[]; ids: Set<string>; pivot: Point }
    | { kind: "marquee"; keep: Set<string> }
    /** Pulling the curve handles of the point just placed with the pen. */
    | { kind: "bend"; index: number; closing: boolean }
    | { kind: "nodes"; path: PathShape; which: Set<number> }
    | { kind: "handle"; path: PathShape; index: number; side: HandleSide }
  );

/** Screen pixels of the margin that catches clicks on thin lines. */
const GRAB = 12;

const angleTo = (from: Point, to: Point) => (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;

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
  private hover: Point | null = null;
  private textInput: TextInput | null = null;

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
    this.drawOverlay();
    this.textInput?.place(this.svg, this.scale);
  }

  private drawOverlay() {
    if (this.textInput) this.overlay.replaceChildren();
    else {
      const { scale, marquee, hover } = this;
      renderOverlay(this.overlay, this.state, { scale, marquee, hover });
    }
  }

  private renderShapes() {
    this.shapesG.replaceChildren();
    const { draft, style } = this.state;
    const live: Shape[] = this.drag?.kind === "draw" ? [this.drag.shape] : [];
    if (draft) {
      const stroke = style.stroke ?? DEFAULT_STYLE.stroke;
      live.push({ ...style, stroke, id: "draft", type: "path", nodes: draft, closed: false });
    }
    for (const shape of [...this.state.sketch.shapes, ...live]) {
      if (shape.hidden || shape.id === this.textInput?.shape.id) continue;
      const g = svgEl(this.shapesG, "g", { "data-id": shape.id, class: "odd-sketch-shape" });
      appendNode(g, nodeOf(shape));
      // Something wider (or, for text, the whole box) to click on.
      if (shape.type === "text") {
        const { x, y, w, h } = localBounds(shape, measureText);
        const box = { x, y, width: w, height: h, fill: "transparent", "pointer-events": "all" };
        svgEl(g, "rect", { ...box, ...turnOf(shape) });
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

  // ------------------------------------------------------------ pointer

  private pointOf(e: MouseEvent): Point {
    const r = this.svg.getBoundingClientRect();
    return [round((e.clientX - r.left) / this.scale), round((e.clientY - r.top) / this.scale)];
  }

  private shapeAt(target: EventTarget | null): Shape | null {
    const id = (target as Element | null)?.closest("[data-id]")?.getAttribute("data-id");
    return this.state.sketch.shapes.find((s) => s.id === id) ?? null;
  }

  /** The topmost closed shape around a point: unfilled ones can't be hit in the middle. */
  private shapeAround(point: Point): Shape | null {
    return [...this.state.sketch.shapes].reverse().find((s) => !s.hidden && contains(s, point)) ?? null;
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

    if (!(state.editing && this.grabPoint(e, base)) && !this.grabHandle(e, base)) {
      if (state.tool === "select") this.grab(e, base);
      else if (state.tool === "path") this.penDown(e, base);
      else if (state.tool === "text") {
        const under = this.shapeAt(e.target);
        this.openText(under?.type === "text" ? under : this.newText(from), under?.type !== "text");
        return;
      } else this.drag = { ...base, kind: "draw", shape: this.newShape(from), points: [from] };
    }
    this.svg.setPointerCapture(e.pointerId);
    this.render();
  }

  /** The resize, end and rotate handles of the selection. */
  private grabHandle(e: PointerEvent, base: DragBase): boolean {
    const el = e.target as SVGElement;
    const { state } = this;
    const selected = state.selected();
    const { rotate: turning, end, sx, sy } = el.dataset;
    if (turning !== undefined) {
      const b = unionBounds(selected.map((s) => boundsOf(s, measureText)));
      if (!b) return false;
      const pivot: Point = [b.x + b.w / 2, b.y + b.h / 2];
      const ids = new Set(state.selection);
      this.drag = { ...base, kind: "rotate", shapes: state.sketch.shapes, ids, pivot };
      return true;
    }
    const shape = selected.length === 1 ? selected[0]! : null;
    if (!shape || !el.classList.contains("odd-sketch-handle")) return false;
    if (end === "a" || end === "b") this.drag = { ...base, kind: "end", shape, end };
    else this.drag = { ...base, kind: "resize", shape, sx: Number(sx) as Side, sy: Number(sy) as Side };
    return true;
  }

  /** Point editing: a point, a curve handle, or the line itself (adds a point). */
  private grabPoint(e: PointerEvent, base: DragBase): boolean {
    const { state } = this;
    const path = state.editedPath();
    if (!path) return false;
    const { node, handle, index } = (e.target as SVGElement).dataset;
    if (handle === "in" || handle === "out") {
      this.drag = { ...base, kind: "handle", path, index: Number(index), side: handle };
      return true;
    }
    if (node !== undefined) {
      const i = Number(node);
      if (e.shiftKey) {
        if (!state.nodes.delete(i)) state.nodes.add(i);
      } else if (!state.nodes.has(i)) state.nodes = new Set([i]);
      this.drag = { ...base, kind: "nodes", path, which: new Set(state.nodes) };
      return true;
    }
    const near = nearestOnPath(path.nodes, path.closed, base.from);
    if (near && near.distance * this.scale < GRAB / 2) {
      const next = { ...path, nodes: insertNode(path.nodes, path.closed, near.segment, near.t) };
      state.nodes = new Set([near.segment + 1]);
      state.previewShapes(state.replaced(next));
      this.drag = { ...base, kind: "nodes", path: next, which: new Set(state.nodes) };
      return true;
    }
    // Elsewhere on the same shape unpicks; outside it ends point editing.
    if (this.shapeAt(e.target)?.id === path.id || contains(path, base.from)) {
      state.nodes.clear();
      return true;
    }
    state.stopEditing();
    return false;
  }

  /** Pen tool: place a point (dragging curves it), or close the path on its first point. */
  private penDown(e: PointerEvent, base: DragBase) {
    const { state } = this;
    const draft = state.draft ?? [];
    const first = draft[0];
    if (draft.length > 1 && first && distance(first.p, base.from) * this.scale < GRAB) {
      this.drag = { ...base, from: first.p, kind: "bend", index: 0, closing: true };
      return;
    }
    const last = draft[draft.length - 1];
    const at = e.shiftKey && last ? snapAngle(last.p, base.from) : base.from;
    this.drag = { ...base, from: at, kind: "bend", index: draft.length, closing: false };
    this.hover = null;
    state.addDraftNode({ p: at });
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
    const members = withGroups(state.sketch.shapes, [shape.id]);
    if (e.shiftKey) {
      state.toggleSelected(members);
      return;
    }
    if (!state.selection.has(shape.id)) state.select(members);
    this.drag = { ...base, kind: "move", shapes: state.sketch.shapes, ids: new Set(state.selection) };
  }

  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d) {
      if (!this.state.draft) return;
      this.hover = this.pointOf(e);
      this.drawOverlay();
      return;
    }
    if (e.pointerId !== d.pointer) return;
    const to = this.pointOf(e);
    // A click with a shaky hand isn't a move.
    if (!d.moved && distance(d.from, to) * this.scale < 3 && d.kind !== "draw") return;
    d.moved = true;
    const { state } = this;
    const preview = (shape: Shape) => state.previewShapes(state.replaced(shape));

    switch (d.kind) {
      case "draw":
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
        break;
      case "move": {
        const dx = to[0] - d.from[0];
        const dy = to[1] - d.from[1];
        state.previewShapes(d.shapes.map((s) => (d.ids.has(s.id) ? translate(s, dx, dy) : s)));
        break;
      }
      case "resize":
        preview(resizeByHandle(d.shape, d.sx, d.sy, to, e.shiftKey));
        break;
      case "end": {
        if (d.shape.type !== "line" && d.shape.type !== "arrow") break;
        const other = d.end === "a" ? d.shape.b : d.shape.a;
        preview({ ...d.shape, [d.end]: e.shiftKey ? snapAngle(other, to) : to });
        break;
      }
      case "rotate": {
        let by = angleTo(d.pivot, to) - angleTo(d.pivot, d.from);
        if (e.shiftKey) {
          // Steps of 15°, counted from upright when a single turned shape remembers its angle.
          const only = d.ids.size === 1 ? d.shapes.find((s) => d.ids.has(s.id)) : undefined;
          const start = only ? rotationOf(only) : 0;
          by = Math.round((start + by) / 15) * 15 - start;
        }
        state.previewShapes(d.shapes.map((s) => (d.ids.has(s.id) ? rotate(s, by, d.pivot) : s)));
        break;
      }
      case "bend": {
        const node = state.draft?.[d.index];
        if (node) state.setDraftNode(d.index, { p: node.p, in: mirror(to, node.p), out: to });
        break;
      }
      case "nodes": {
        const dx = to[0] - d.from[0];
        const dy = to[1] - d.from[1];
        preview({ ...d.path, nodes: moveNodes(d.path.nodes, d.which, dx, dy) });
        break;
      }
      case "handle": {
        const nodes = d.path.nodes.map((n, i) => (i === d.index ? moveHandle(n, d.side, to, e.altKey) : n));
        preview({ ...d.path, nodes });
        break;
      }
      case "marquee": {
        this.marquee = boxBetween(d.from, to);
        const inside = state.sketch.shapes
          .filter((s) => !s.hidden && intersects(this.marquee!, boundsOf(s, measureText)))
          .map((s) => s.id);
        state.select([...d.keep, ...withGroups(state.sketch.shapes, inside)]);
      }
    }
  }

  private up(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    this.marquee = null;
    if (d.kind === "draw") this.finishDraw(d);
    else if (d.kind === "marquee") this.render();
    else if (d.kind === "bend") {
      if (d.closing) this.state.finishPath(true);
      else this.render();
    } else this.state.commit();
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
    const { state } = this;
    // The two clicks placed the same point twice: finishing counts it once.
    if (state.draft) {
      state.finishPath(false, 4 / this.scale);
      return;
    }
    if (state.tool !== "select") return;
    const target = this.svg.ownerDocument.elementFromPoint(e.clientX, e.clientY) as SVGElement | null;
    const path = state.editedPath();
    if (path) {
      const node = target?.dataset.node;
      if (node === undefined) return;
      const nodes = toggleSmooth(path.nodes, path.closed, Number(node));
      state.commitShapes(state.replaced({ ...path, nodes }));
      return;
    }
    // A handle of the selection can sit right over the shape.
    const onHandle = target?.classList.contains("odd-sketch-handle") && state.selection.size === 1;
    const shape = this.shapeAt(target) ?? (onHandle ? state.selected()[0]! : null) ?? this.shapeAround(this.pointOf(e));
    if (shape) this.edit(shape);
  }

  /** Double-click or Enter on a shape: type in a text, or edit the points. */
  private edit(shape: Shape): boolean {
    if (shape.type === "text") this.openText(shape, false);
    // Lines and arrows have no points mode: picking one out of its group shows its ends.
    else if (!this.state.editPoints(shape.id)) this.state.select([shape.id]);
    return true;
  }

  /** Keys for the path being drawn and for point editing; true if the key was used. */
  keydown(e: KeyboardEvent): boolean {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const { state } = this;
    const erase = e.key === "Backspace" || e.key === "Delete";
    if (state.draft) {
      if (e.key === "Enter") state.finishPath();
      else if (erase) state.popDraft();
      else return false;
      return true;
    }
    if (state.editing) {
      const arrows: Record<string, Point> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1]
      };
      const arrow = arrows[e.key];
      const by = e.shiftKey ? 20 : 2;
      if (e.key === "Enter") state.stopEditing();
      else if (erase) state.removeNodes();
      else if (arrow) state.nudgeNodes(arrow[0] * by, arrow[1] * by);
      else return false;
      return true;
    }
    const selected = state.selected();
    return e.key === "Enter" && selected.length === 1 && this.edit(selected[0]!);
  }

  private openText(shape: TextShape, isNew: boolean) {
    this.textInput = new TextInput(
      this.holder,
      shape,
      isNew,
      () => this.textInput?.place(this.svg, this.scale),
      () => this.commitText()
    );
    this.render();
  }

  /** Keeps what's being typed. Empty text removes the shape. */
  commitText(): boolean {
    const input = this.textInput;
    if (!input) return false;
    this.textInput = null;
    const text = input.take();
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
