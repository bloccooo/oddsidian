// The editor's memory: the sketch, what's selected, the current tool and style, undo / redo,
// copied shapes.
// The board, tool strip, inspector and shape list all read it and redraw when it changes. Pure.
import {
  DEFAULT_STYLE,
  type PathShape,
  type Ratio,
  type Shape,
  type ShapeType,
  type Sketch,
  type Style,
  newId,
  styleFields,
  toPath,
  translate
} from "../sketch/model";
import { copiesOf, group, reorder, tidyGroups, ungroup } from "../sketch/groups";
import { type PathNode, distance, moveNodes } from "../sketch/path";

export type Tool = "select" | ShapeType;
export type ColorKey = "stroke" | "fill";

/** Colour used when a line or fill is switched on and none is remembered. */
const SWITCH_ON: Record<ColorKey, string> = { stroke: "#1e1e1e", fill: "#a5d8ff" };

/** Copied shapes, kept while Obsidian is open so they can go into another sketch. */
let clipboard: Shape[] = [];

export class EditorState {
  sketch: Sketch;
  selection = new Set<string>();
  tool: Tool = "pen";
  /** Style of the next shape. */
  style: Style = { ...DEFAULT_STYLE };
  /** The path being drawn with the pen tool, not yet a shape. */
  draft: PathNode[] | null = null;
  /** The shape whose points are being edited, and which points are picked. */
  editing: string | null = null;
  nodes = new Set<number>();

  private past: Sketch[] = [];
  private future: Sketch[] = [];
  /** The sketch before an unfinished change (a drag, a slider being moved). */
  private before: Sketch | null = null;
  private readonly listeners: (() => void)[] = [];
  private readonly saved: Sketch;
  /** Colours of switched-off lines and fills, to bring back. */
  private readonly colors = new Map<string, string>();

  constructor(sketch: Sketch) {
    this.sketch = sketch;
    this.saved = sketch;
  }

  onChange(listener: () => void) {
    this.listeners.push(listener);
  }

  emit() {
    for (const l of this.listeners) l();
  }

  get dirty(): boolean {
    return (this.draft?.length ?? 0) > 1 || JSON.stringify(this.sketch) !== JSON.stringify(this.saved);
  }

  get canUndo(): boolean {
    return this.past.length > 0 || this.draft !== null;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  selected(): Shape[] {
    return this.sketch.shapes.filter((s) => this.selection.has(s.id));
  }

  // ------------------------------------------------------------ changes

  /** Shows a change without making an undo step yet: end with `commit` or `revert`. */
  preview(next: Sketch) {
    this.before ??= this.sketch;
    this.sketch = next;
    this.emit();
  }

  previewShapes(shapes: Shape[]) {
    this.preview({ ...this.sketch, shapes });
  }

  /** Makes what was previewed (or `next`) one undo step. */
  commit(next: Sketch = this.sketch) {
    const from = this.before ?? this.sketch;
    this.before = null;
    this.sketch = next;
    if (JSON.stringify(from) !== JSON.stringify(next)) {
      this.past.push(from);
      this.future = [];
    }
    this.emit();
  }

  commitShapes(shapes: Shape[]) {
    this.commit({ ...this.sketch, shapes: tidyGroups(shapes) });
  }

  revert() {
    if (!this.before) return;
    this.sketch = this.before;
    this.before = null;
    this.emit();
  }

  undo() {
    // While drawing a path, undo takes back its last point.
    if (this.draft) return this.popDraft();
    this.revert();
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.sketch);
    this.sketch = prev;
    this.prune();
    this.emit();
  }

  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.sketch);
    this.sketch = next;
    this.prune();
    this.emit();
  }

  /** Drops selected ids that no longer exist or are hidden. */
  private prune() {
    const there = new Set(this.sketch.shapes.filter((s) => !s.hidden).map((s) => s.id));
    this.selection = new Set([...this.selection].filter((id) => there.has(id)));
    // Point numbers may mean something else now.
    this.nodes.clear();
    this.leaveIfGone();
  }

  private leaveIfGone() {
    if (this.editing && !(this.selection.size === 1 && this.selection.has(this.editing))) {
      this.editing = null;
      this.nodes.clear();
    }
  }

  // ------------------------------------------------------------ selection and tool

  select(ids: Iterable<string>) {
    this.selection = new Set(ids);
    this.leaveIfGone();
    this.emit();
  }

  /** Shift-click: adds the shapes (a group counts as one) to the selection, or takes them out. */
  toggleSelected(ids: string[]) {
    const all = ids.every((id) => this.selection.has(id));
    for (const id of ids) {
      if (all) this.selection.delete(id);
      else this.selection.add(id);
    }
    this.leaveIfGone();
    this.emit();
  }

  setTool(tool: Tool) {
    if (tool !== "path") this.finishPath();
    this.tool = tool;
    if (tool !== "select") this.selection.clear();
    this.leaveIfGone();
    this.emit();
  }

  // ------------------------------------------------------------ pen tool

  addDraftNode(node: PathNode) {
    this.draft = [...(this.draft ?? []), node];
    this.emit();
  }

  setDraftNode(index: number, node: PathNode) {
    if (!this.draft) return;
    this.draft = this.draft.map((n, i) => (i === index ? node : n));
    this.emit();
  }

  popDraft() {
    const rest = this.draft?.slice(0, -1);
    this.draft = rest?.length ? rest : null;
    this.emit();
  }

  /**
   * Makes the drawn points a shape (at least two are needed) and selects it. Points closer than
   * `tolerance` to the one before (a double-click) count once.
   */
  finishPath(closed = false, tolerance = 0.5): boolean {
    const draft = this.draft;
    if (!draft) return false;
    this.draft = null;
    const nodes = draft.filter((n, i) => i === 0 || distance(n.p, draft[i - 1]!.p) > tolerance);
    if (nodes.length < 2) {
      this.emit();
      return true;
    }
    const { style } = this;
    const stroke = style.stroke ?? (style.fill ? null : DEFAULT_STYLE.stroke);
    const shape: PathShape = { ...style, stroke, id: newId(), type: "path", nodes, closed };
    this.tool = "select";
    this.selection = new Set([shape.id]);
    this.add(shape);
    return true;
  }

  // ------------------------------------------------------------ point editing

  /** Starts editing a shape's points; false if it has none to edit. */
  editPoints(id: string): boolean {
    const shape = this.sketch.shapes.find((s) => s.id === id);
    if (!shape || !toPath(shape)) return false;
    this.selection = new Set([id]);
    this.editing = id;
    this.nodes.clear();
    this.emit();
    return true;
  }

  stopEditing(): boolean {
    if (!this.editing) return false;
    this.editing = null;
    this.nodes.clear();
    this.emit();
    return true;
  }

  /** The edited shape as a path. It only becomes one in the sketch once a point changes. */
  editedPath(): PathShape | null {
    const shape = this.sketch.shapes.find((s) => s.id === this.editing);
    return shape ? toPath(shape) : null;
  }

  /** The sketch's shapes with `shape` in place of the one with its id. */
  replaced(shape: Shape): Shape[] {
    return this.sketch.shapes.map((s) => (s.id === shape.id ? shape : s));
  }

  nudgeNodes(dx: number, dy: number) {
    const path = this.editedPath();
    if (!path || !this.nodes.size) return;
    this.commitShapes(this.replaced({ ...path, nodes: moveNodes(path.nodes, this.nodes, dx, dy) }));
  }

  /** Deletes the picked points; a path left with fewer than two goes entirely. */
  removeNodes() {
    const path = this.editedPath();
    if (!path || !this.nodes.size) return;
    const nodes = path.nodes.filter((_, i) => !this.nodes.has(i));
    this.nodes.clear();
    if (nodes.length > 1) this.commitShapes(this.replaced({ ...path, nodes }));
    else {
      this.editing = null;
      this.remove(new Set([path.id]));
    }
  }

  // ------------------------------------------------------------ actions

  /** Changes the style of the selection, and of what's drawn next. `final: false` while sliding. */
  setStyle(patch: Partial<Style>, final = true) {
    this.style = { ...this.style, ...patch };
    if (!this.selection.size) return this.emit();
    const shapes = this.sketch.shapes.map((s) => (this.selection.has(s.id) ? { ...s, ...patch } : s));
    if (final) this.commitShapes(shapes);
    else this.previewShapes(shapes);
  }

  /** Switches the line or fill of the selection (or of what's drawn next) on or off. */
  setColorOn(key: ColorKey, on: boolean) {
    const toggled = <T extends Style>(style: T, id: string): T => {
      const current = style[key];
      if (current) this.colors.set(`${id}:${key}`, current);
      return { ...style, [key]: on ? (current ?? this.colors.get(`${id}:${key}`) ?? SWITCH_ON[key]) : null };
    };
    this.style = toggled(this.style, "next");
    if (!this.selection.size) return this.emit();
    this.commitShapes(
      this.sketch.shapes.map((s) =>
        this.selection.has(s.id) && (key === "stroke" || styleFields(s.type).fill) ? toggled(s, s.id) : s
      )
    );
  }

  setRatio(ratio: Ratio) {
    this.commit({ ...this.sketch, ratio });
  }

  add(shape: Shape) {
    this.commitShapes([...this.sketch.shapes, shape]);
  }

  remove(ids: ReadonlySet<string> = this.selection) {
    const shapes = this.sketch.shapes.filter((s) => !ids.has(s.id));
    for (const id of [...ids]) this.selection.delete(id);
    this.leaveIfGone();
    this.commitShapes(shapes);
  }

  duplicate() {
    this.insert(this.selected());
  }

  copy() {
    const selected = this.selected();
    if (selected.length) clipboard = selected;
  }

  cut() {
    if (!this.selection.size) return;
    // Kept one step back, so pasting puts them where they were.
    clipboard = this.selected().map((s) => translate(s, -24, -24));
    this.remove();
  }

  paste() {
    if (!clipboard.length) return;
    this.setTool("select");
    // Pasting again steps further along.
    clipboard = this.insert(clipboard);
  }

  /** Adds copies of the shapes, a step down and right, and selects them. */
  private insert(shapes: Shape[]): Shape[] {
    if (!shapes.length) return [];
    const copies = copiesOf(shapes.map((s) => translate(s, 24, 24)));
    this.selection = new Set(copies.map((s) => s.id));
    this.leaveIfGone();
    this.commitShapes([...this.sketch.shapes, ...copies]);
    return copies;
  }

  group() {
    this.commitShapes(group(this.sketch.shapes, this.selection));
  }

  ungroup() {
    this.commitShapes(ungroup(this.sketch.shapes, this.selection));
  }

  nudge(dx: number, dy: number) {
    if (!this.selection.size) return;
    this.commitShapes(this.sketch.shapes.map((s) => (this.selection.has(s.id) ? translate(s, dx, dy) : s)));
  }

  step(step: 1 | -1) {
    this.commitShapes(reorder(this.sketch.shapes, this.selection, step));
  }

  /** Hides the shapes, or shows them all if they're all hidden. */
  toggleHidden(ids: ReadonlySet<string>) {
    const hide = this.sketch.shapes.some((s) => ids.has(s.id) && !s.hidden);
    const shapes = this.sketch.shapes.map((s) => (ids.has(s.id) ? { ...s, hidden: hide || undefined } : s));
    if (hide) for (const id of ids) this.selection.delete(id);
    this.leaveIfGone();
    this.commitShapes(shapes);
  }
}
