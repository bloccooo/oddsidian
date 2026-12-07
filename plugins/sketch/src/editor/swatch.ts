// A colour setting as a single square; clicking it opens a small palette.

const PALETTE = [
  "#1e1e1e",
  "#868e96",
  "#ffffff",
  "#f03e3e",
  "#f76707",
  "#fcc419",
  "#2fb344",
  "#228be6",
  "#7950f2",
  "#ffc9c9",
  "#fff3bf",
  "#b2f2bb",
  "#a5d8ff",
  "#d0bfff"
];

export interface Swatch {
  /** Shows a colour (null: none, undefined: the selection has several). */
  set(value: string | null | undefined): void;
}

export function createSwatch(
  row: HTMLElement,
  label: string,
  onPick: (value: string | null) => void
): Swatch & { close(): boolean } {
  const wrap = row.createDiv({ cls: "odd-sketch-swatch-wrap" });
  const button = wrap.createEl("button", { cls: "odd-sketch-swatch", attr: { "aria-label": `${label} colour` } });
  let popover: HTMLElement | null = null;
  let current: string | null | undefined;
  const outside = (e: PointerEvent) => {
    if (!wrap.contains(e.target as Node)) close();
  };
  const close = (): boolean => {
    if (!popover) return false;
    popover.remove();
    popover = null;
    wrap.ownerDocument.removeEventListener("pointerdown", outside, true);
    return true;
  };
  const pick = (value: string | null) => {
    close();
    onPick(value);
  };

  button.onclick = () => {
    if (close()) return;
    popover = wrap.createDiv({ cls: "odd-sketch-palette" });
    const none = popover.createEl("button", { cls: "odd-sketch-swatch is-none", attr: { "aria-label": "None" } });
    none.onclick = () => pick(null);
    for (const color of PALETTE) {
      const b = popover.createEl("button", { cls: "odd-sketch-swatch", attr: { "aria-label": color } });
      b.style.setProperty("--swatch", color);
      b.toggleClass("is-active", color === current);
      b.onclick = () => pick(color);
    }
    const custom = popover.createEl("input", {
      cls: "odd-sketch-custom-color",
      attr: { type: "color", "aria-label": "Any colour" }
    });
    custom.value = current ?? "#1e1e1e";
    custom.addEventListener("change", () => pick(custom.value));
    wrap.ownerDocument.addEventListener("pointerdown", outside, true);
  };

  return {
    close,
    set(value) {
      current = value;
      button.toggleClass("is-none", value === null);
      button.toggleClass("is-mixed", value === undefined);
      button.style.setProperty("--swatch", value ?? "transparent");
    }
  };
}
