// A small floating panel under a button (colour picker, callout style). One at a time; closes
// on Escape or a click elsewhere. Clicking inside it doesn't take the editor's focus away.
import { setIcon } from "obsidian";
import { COLORS, COLOR_LABELS, type Color } from "./colors";

let current: (() => void) | null = null;

export function closePopover() {
  current?.();
}

export function openPopover(anchor: HTMLElement, build: (el: HTMLElement, close: () => void) => void): () => void {
  closePopover();
  const doc = anchor.ownerDocument;
  const win = doc.defaultView ?? window;
  const el = doc.body.createDiv({ cls: "odd-edits-popover" });
  el.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener("click", (e) => e.stopPropagation());
  const close = () => {
    el.remove();
    doc.removeEventListener("mousedown", onOutside, true);
    doc.removeEventListener("keydown", onKey, true);
    if (current === close) current = null;
  };
  const onOutside = (e: MouseEvent) => {
    if (!el.contains(e.target as Node) && !anchor.contains(e.target as Node)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };
  build(el, close);
  const r = anchor.getBoundingClientRect();
  let top = r.bottom + 6;
  if (top + el.offsetHeight > win.innerHeight - 8) top = Math.max(8, r.top - el.offsetHeight - 6);
  const left = Math.max(8, Math.min(r.left, win.innerWidth - el.offsetWidth - 8));
  el.style.top = `${Math.round(top)}px`;
  el.style.left = `${Math.round(left)}px`;
  doc.addEventListener("mousedown", onOutside, true);
  doc.addEventListener("keydown", onKey, true);
  current = close;
  return close;
}

/** A labelled row of swatch buttons. */
export function swatchRow(
  parent: HTMLElement,
  label: string,
  items: { cls: string; label: string; text?: string; icon?: string; active?: boolean; onClick: () => void }[]
) {
  const row = parent.createDiv({ cls: "odd-edits-popover-row" });
  row.createDiv({ cls: "odd-edits-popover-label", text: label });
  const list = row.createDiv({ cls: "odd-edits-swatches" });
  for (const it of items) {
    const b = list.createEl("button", {
      cls: `odd-edits-swatch ${it.cls}${it.active ? " is-active" : ""}`,
      attr: { "aria-label": it.label, "data-tooltip-position": "top" }
    });
    if (it.icon) setIcon(b, it.icon);
    else b.setText(it.text ?? "A");
    b.addEventListener("click", it.onClick);
  }
}

export const colorItems = (cls: (c: Color) => string, onPick: (c: Color) => void, active?: Color | null) =>
  COLORS.map((c) => ({ cls: cls(c), label: COLOR_LABELS[c], active: active === c, onClick: () => onPick(c) }));
