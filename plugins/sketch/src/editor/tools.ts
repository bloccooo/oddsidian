// The tool strip floating over the canvas: one icon per tool, then undo and redo.
import { setIcon } from "obsidian";
import type { EditorState, Tool } from "./state";

export const TOOLS: { tool: Tool; icon: string; label: string; key: string; shift?: boolean }[] = [
  { tool: "select", icon: "mouse-pointer-2", label: "Select", key: "v" },
  { tool: "pen", icon: "pencil", label: "Pencil", key: "p", shift: true },
  { tool: "path", icon: "pen-tool", label: "Pen", key: "p" },
  { tool: "line", icon: "minus", label: "Line", key: "l" },
  { tool: "arrow", icon: "move-up-right", label: "Arrow", key: "a" },
  { tool: "rect", icon: "square", label: "Rectangle", key: "r" },
  { tool: "ellipse", icon: "circle", label: "Circle", key: "o" },
  { tool: "text", icon: "type", label: "Text", key: "t" }
];

export function iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): HTMLElement {
  const el = parent.createEl("button", { cls: "clickable-icon", attr: { "aria-label": label } });
  setIcon(el, icon);
  el.onclick = onClick;
  return el;
}

export function buildToolStrip(parent: HTMLElement, state: EditorState): () => void {
  const strip = parent.createDiv({ cls: "odd-sketch-tools" });
  const buttons = TOOLS.map((t) => ({
    tool: t.tool,
    el: iconButton(strip, t.icon, `${t.label} (${t.shift ? "⇧" : ""}${t.key.toUpperCase()})`, () =>
      state.setTool(t.tool)
    )
  }));
  strip.createDiv({ cls: "odd-sketch-divider" });
  const undo = iconButton(strip, "undo-2", "Undo (⌘Z)", () => state.undo());
  const redo = iconButton(strip, "redo-2", "Redo (⇧⌘Z)", () => state.redo());
  return () => {
    for (const b of buttons) b.el.toggleClass("is-active", b.tool === state.tool);
    undo.toggleAttribute("disabled", !state.canUndo);
    redo.toggleAttribute("disabled", !state.canRedo);
  };
}
