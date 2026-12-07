// The text box placed over the canvas while typing a text shape.
import { FONT } from "../sketch/file";
import { TEXT_LINE_HEIGHT, type TextShape, rotationOf } from "../sketch/model";
import { measureText } from "./dom";

export class TextInput {
  private readonly el: HTMLTextAreaElement;

  constructor(
    private readonly holder: HTMLElement,
    readonly shape: TextShape,
    readonly isNew: boolean,
    onChange: () => void,
    onEnter: () => void
  ) {
    this.el = holder.createEl("textarea", { cls: "odd-sketch-text", attr: { wrap: "off", rows: "1" } });
    this.el.value = shape.text;
    this.el.addEventListener("input", onChange);
    this.el.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        e.stopPropagation();
        onEnter();
      }
    });
    window.setTimeout(() => this.el.focus(), 0);
  }

  place(board: Element, scale: number) {
    const { el, shape } = this;
    const size = shape.size * scale;
    const lines = el.value.split("\n");
    const width = Math.max(...lines.map((l) => measureText(l, size)), size * 4);
    const b = board.getBoundingClientRect();
    const h = this.holder.getBoundingClientRect();
    el.style.left = `${b.left - h.left + shape.x * scale}px`;
    el.style.top = `${b.top - h.top + shape.y * scale}px`;
    el.style.width = `${width + size}px`;
    el.style.height = `${lines.length * size * TEXT_LINE_HEIGHT}px`;
    el.style.font = `${size}px/${TEXT_LINE_HEIGHT} ${FONT}`;
    el.style.color = shape.stroke ?? "#1e1e1e";
    el.style.transformOrigin = "0 0";
    el.style.transform = `rotate(${rotationOf(shape)}deg)`;
  }

  /** Removes the box and returns what was typed. */
  take(): string {
    const text = this.el.value.replace(/\s+$/, "");
    this.el.remove();
    return text;
  }
}
