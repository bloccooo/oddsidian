// The shape list, top shape first: click to select, drag to reorder, hide or delete.
import { setIcon } from "obsidian";
import { type ShapeType, labelOf, moveNextTo } from "../sketch/model";
import type { EditorState } from "./state";
import { TOOLS, iconButton } from "./tools";

const iconOf = (type: ShapeType) => TOOLS.find((t) => t.tool === type)!.icon;

export function buildLayers(parent: HTMLElement, state: EditorState): () => void {
  const root = parent.createDiv({ cls: "odd-sketch-layers" });
  let dragged: string | null = null;

  return () => {
    const scroll = root.scrollTop;
    root.empty();
    for (const shape of [...state.sketch.shapes].reverse()) {
      const row = root.createDiv({ cls: "odd-sketch-layer", attr: { draggable: "true" } });
      row.toggleClass("is-selected", state.selection.has(shape.id));
      row.toggleClass("is-hidden", Boolean(shape.hidden));
      setIcon(row.createSpan({ cls: "odd-sketch-layer-icon" }), iconOf(shape.type));
      row.createSpan({ cls: "odd-sketch-layer-name", text: labelOf(shape) });
      const eye = iconButton(row, shape.hidden ? "eye-off" : "eye", shape.hidden ? "Show" : "Hide", () =>
        state.toggleHidden(shape.id)
      );
      const bin = iconButton(row, "x", "Delete", () => state.remove(new Set([shape.id])));

      row.onclick = (e) => {
        if (eye.contains(e.target as Node) || bin.contains(e.target as Node) || shape.hidden) return;
        state.setTool("select");
        if (e.shiftKey || e.metaKey || e.ctrlKey) state.toggleSelected(shape.id);
        else state.select([shape.id]);
      };
      row.addEventListener("dragstart", (e) => {
        dragged = shape.id;
        e.dataTransfer?.setData("text/plain", shape.id);
      });
      const half = (e: DragEvent) => e.clientY - row.getBoundingClientRect().top < row.offsetHeight / 2;
      const clear = () => row.removeClass("is-drop-above", "is-drop-below");
      row.addEventListener("dragover", (e) => {
        if (!dragged) return;
        e.preventDefault();
        clear();
        row.addClass(half(e) ? "is-drop-above" : "is-drop-below");
      });
      row.addEventListener("dragleave", clear);
      row.addEventListener("drop", (e) => {
        if (!dragged) return;
        e.preventDefault();
        // The list is upside down: above in the list = on top of that shape.
        state.commitShapes(moveNextTo(state.sketch.shapes, dragged, shape.id, half(e)));
        dragged = null;
      });
    }
    root.scrollTop = scroll;
  };
}
