// The shape list, top shape first: click to select, drag to reorder, hide or delete. A group has a
// row of its own with its shapes indented under it.
import { setIcon } from "obsidian";
import { blocksOf, moveNextTo } from "../sketch/groups";
import { type Shape, type ShapeType, labelOf } from "../sketch/model";
import type { EditorState } from "./state";
import { TOOLS, iconButton } from "./tools";

const iconOf = (type: ShapeType) => TOOLS.find((t) => t.tool === type)!.icon;

interface Row {
  /** What the row stands for: one shape, or a whole group. */
  shapes: Shape[];
  /** Its whole block, to drop things next to. */
  block: Shape[];
  /** A shape shown under its group. */
  inGroup: boolean;
  icon: string;
  name: string;
}

export function buildLayers(parent: HTMLElement, state: EditorState): () => void {
  const root = parent.createDiv({ cls: "odd-sketch-layers" });
  let dragged: Row | null = null;
  const idsOf = (shapes: Shape[]) => new Set(shapes.map((s) => s.id));

  const rowsOf = (block: Shape[]): Row[] => {
    const single = (shape: Shape, inGroup: boolean): Row => ({
      shapes: [shape],
      block,
      inGroup,
      icon: iconOf(shape.type),
      name: labelOf(shape)
    });
    if (block.length === 1) return [single(block[0]!, false)];
    const head: Row = { shapes: block, block, inGroup: false, icon: "group", name: "Group" };
    return [head, ...[...block].reverse().map((s) => single(s, true))];
  };

  const draw = (item: Row) => {
    const ids = idsOf(item.shapes);
    const hidden = item.shapes.every((s) => s.hidden);
    const row = root.createDiv({ cls: "odd-sketch-layer", attr: { draggable: "true" } });
    row.toggleClass("is-grouped", item.inGroup);
    row.toggleClass(
      "is-selected",
      item.shapes.every((s) => state.selection.has(s.id))
    );
    row.toggleClass("is-hidden", hidden);
    setIcon(row.createSpan({ cls: "odd-sketch-layer-icon" }), item.icon);
    row.createSpan({ cls: "odd-sketch-layer-name", text: item.name });
    const eye = iconButton(row, hidden ? "eye-off" : "eye", hidden ? "Show" : "Hide", () => state.toggleHidden(ids));
    const bin = iconButton(row, "x", "Delete", () => state.remove(ids));

    row.onclick = (e) => {
      if (eye.contains(e.target as Node) || bin.contains(e.target as Node)) return;
      const visible = item.shapes.filter((s) => !s.hidden).map((s) => s.id);
      if (!visible.length) return;
      state.setTool("select");
      if (e.shiftKey || e.metaKey || e.ctrlKey) state.toggleSelected(visible);
      else state.select(visible);
    };
    row.addEventListener("dragstart", (e) => {
      dragged = item;
      e.dataTransfer?.setData("text/plain", item.shapes[0]!.id);
    });
    // A shape of a group moves inside it; everything else lands beside whole groups.
    const accepts = () => dragged && (!dragged.inGroup || (item.inGroup && item.block[0] === dragged.block[0]));
    const half = (e: DragEvent) => e.clientY - row.getBoundingClientRect().top < row.offsetHeight / 2;
    const clear = () => row.removeClass("is-drop-above", "is-drop-below");
    row.addEventListener("dragover", (e) => {
      if (!accepts()) return;
      e.preventDefault();
      clear();
      row.addClass(half(e) ? "is-drop-above" : "is-drop-below");
    });
    row.addEventListener("dragleave", clear);
    row.addEventListener("drop", (e) => {
      if (!dragged || !accepts()) return;
      e.preventDefault();
      const targets = idsOf(dragged.inGroup ? item.shapes : item.block);
      // The list is upside down: above in the list = on top of that shape.
      state.commitShapes(moveNextTo(state.sketch.shapes, idsOf(dragged.shapes), targets, half(e)));
      dragged = null;
    });
  };

  return () => {
    const scroll = root.scrollTop;
    root.empty();
    for (const block of blocksOf(state.sketch.shapes).reverse()) {
      for (const item of rowsOf(block)) draw(item);
    }
    root.scrollTop = scroll;
  };
}
