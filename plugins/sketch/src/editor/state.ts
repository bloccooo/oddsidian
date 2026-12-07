// The editor's memory: the sketch, what's selected, the current tool and style, undo / redo.
// The board, tool strip, inspector and shape list all read it and redraw when it changes. Pure.
import {
  DEFAULT_STYLE,
  type Ratio,
  type Shape,
  type ShapeType,
  type Sketch,
  type Style,
  newId,
  reorder,
  translate
} from "../sketch/model";

export type Tool = "select" | ShapeType;

export class EditorState {
  sketch: Sketch;
  selection = new Set<string>();
  tool: Tool = "pen";
  /** Style of the next shape. */
  style: Style = { ...DEFAULT_STYLE };

  private past: Sketch[] = [];
  private future: Sketch[] = [];
  /** The sketch before an unfinished change (a drag, a slider being moved). */
  private before: Sketch | null = null;
  private readonly listeners: (() => void)[] = [];
  private readonly saved: Sketch;

  constructor(sketch: Sketch) {
    this.sketch = sketch;
    this.saved = sketch;
  }

  onChange(listener: () => void) {
    this.listeners.push(listener);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  get dirty(): boolean {
    return JSON.stringify(this.sketch) !== JSON.stringify(this.saved);
  }

  get canUndo(): boolean {
    return this.past.length > 0;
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
    this.commit({ ...this.sketch, shapes });
  }

  revert() {
    if (!this.before) return;
    this.sketch = this.before;
    this.before = null;
    this.emit();
  }

  undo() {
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
  }

  // ------------------------------------------------------------ selection and tool

  select(ids: Iterable<string>) {
    this.selection = new Set(ids);
    this.emit();
  }

  toggleSelected(id: string) {
    if (!this.selection.delete(id)) this.selection.add(id);
    this.emit();
  }

  setTool(tool: Tool) {
    this.tool = tool;
    if (tool !== "select") this.selection.clear();
    this.emit();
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

  setRatio(ratio: Ratio) {
    this.commit({ ...this.sketch, ratio });
  }

  add(shape: Shape) {
    this.commitShapes([...this.sketch.shapes, shape]);
  }

  remove(ids: ReadonlySet<string> = this.selection) {
    const shapes = this.sketch.shapes.filter((s) => !ids.has(s.id));
    for (const id of [...ids]) this.selection.delete(id);
    this.commitShapes(shapes);
  }

  duplicate() {
    const copies = this.selected().map((s) => ({ ...translate(s, 24, 24), id: newId() }));
    if (!copies.length) return;
    this.selection = new Set(copies.map((s) => s.id));
    this.commitShapes([...this.sketch.shapes, ...copies]);
  }

  nudge(dx: number, dy: number) {
    if (!this.selection.size) return;
    this.commitShapes(this.sketch.shapes.map((s) => (this.selection.has(s.id) ? translate(s, dx, dy) : s)));
  }

  step(step: 1 | -1) {
    this.commitShapes(reorder(this.sketch.shapes, this.selection, step));
  }

  toggleHidden(id: string) {
    const shapes = this.sketch.shapes.map((s) => (s.id === id ? { ...s, hidden: !s.hidden || undefined } : s));
    if (shapes.some((s) => s.id === id && s.hidden)) this.selection.delete(id);
    this.commitShapes(shapes);
  }
}
