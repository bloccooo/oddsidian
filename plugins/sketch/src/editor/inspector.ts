// Style of the selected shapes, or of what's about to be drawn. Only the settings that mean
// something for them are shown. Rows are built once and updated, so sliders can be dragged.
import { type ShapeType, type Style, styleFields } from "../sketch/model";
import type { EditorState } from "./state";
import { createSwatch } from "./swatch";
import { iconButton } from "./tools";

export interface Inspector {
  update(): void;
  /** Closes an open palette; false if none was open. */
  closePopovers(): boolean;
}

export function buildInspector(parent: HTMLElement, state: EditorState): Inspector {
  const root = parent.createDiv({ cls: "odd-sketch-inspector" });
  const row = (label: string) => {
    const el = root.createDiv({ cls: "odd-sketch-row" });
    const name = el.createSpan({ cls: "odd-sketch-label", text: label });
    return { el, name };
  };

  const strokeRow = row("Stroke");
  const stroke = createSwatch(strokeRow.el, "Stroke", (v) => state.setStyle({ stroke: v }));
  const fillRow = row("Fill");
  const fill = createSwatch(fillRow.el, "Fill", (v) => state.setStyle({ fill: v }));

  const slider = (label: string, min: number, max: number, toStyle: (v: number) => Partial<Style>) => {
    const r = row(label);
    const input = r.el.createEl("input", {
      cls: "slider",
      attr: { type: "range", min: String(min), max: String(max), step: "1", "aria-label": label }
    });
    const value = r.el.createSpan({ cls: "odd-sketch-value" });
    input.addEventListener("input", () => state.setStyle(toStyle(Number(input.value)), false));
    input.addEventListener("change", () => state.setStyle(toStyle(Number(input.value))));
    return {
      el: r.el,
      set(v: number) {
        input.value = String(v);
        value.setText(String(Math.round(v)));
      }
    };
  };
  const width = slider("Width", 1, 40, (v) => ({ width: v }));
  const size = slider("Size", 16, 160, (v) => ({ size: v }));
  const opacity = slider("Opacity", 5, 100, (v) => ({ opacity: v / 100 }));

  const actions = root.createDiv({ cls: "odd-sketch-actions" });
  iconButton(actions, "copy", "Duplicate (⌘D)", () => state.duplicate());
  iconButton(actions, "arrow-up", "Bring forward (⌘])", () => state.step(1));
  iconButton(actions, "arrow-down", "Send backward (⌘[)", () => state.step(-1));
  iconButton(actions, "trash-2", "Delete (⌫)", () => state.remove());

  return {
    closePopovers: () => [stroke.close(), fill.close()].some(Boolean),
    update() {
      const selected = state.selected();
      const types: ShapeType[] = selected.length
        ? selected.map((s) => s.type)
        : state.tool === "select"
          ? []
          : [state.tool];
      root.toggle(types.length > 0);
      actions.toggle(selected.length > 0);
      if (!types.length) return;

      const fields = types.map(styleFields);
      // A new pencil line never starts filled; a drawing can be filled once it exists.
      fillRow.el.toggle(fields.some((f) => f.fill) && (selected.length > 0 || state.tool !== "pen"));
      width.el.toggle(fields.some((f) => f.width));
      size.el.toggle(fields.some((f) => f.size));
      strokeRow.name.setText(types.every((t) => t === "text") ? "Colour" : "Stroke");

      const styles: Style[] = selected.length ? selected : [state.style];
      const first = styles[0]!;
      const shared = <K extends keyof Style>(key: K) =>
        styles.every((s) => s[key] === first[key]) ? first[key] : undefined;
      stroke.set(shared("stroke"));
      fill.set(shared("fill"));
      width.set(first.width);
      size.set(first.size);
      opacity.set(Math.round(first.opacity * 100));
    }
  };
}
