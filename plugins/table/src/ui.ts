// Small UI pieces shared by the table view and its popovers.
import { type App, Modal } from "obsidian";
import type { ColumnType, TagOption } from "@oddsidian/shared/table";

export const TYPE_LABELS: Record<ColumnType, string> = {
  text: "Text",
  longtext: "Long text",
  checkbox: "Checkbox",
  tags: "Tags",
  date: "Date"
};

export const TYPE_ICONS: Record<ColumnType, string> = {
  text: "text",
  longtext: "align-left",
  checkbox: "check-square",
  tags: "tags",
  date: "calendar"
};

export function createPill(parent: HTMLElement, option: Pick<TagOption, "name" | "color">): HTMLElement {
  const pill = parent.createSpan({ cls: "odd-table-pill", text: option.name || "Untitled" });
  pill.dataset.color = option.color;
  return pill;
}

/** A yes/no question in Obsidian's own dialog style. */
export function confirmDialog(app: App, opts: { title: string; text: string; confirm: string; onConfirm: () => void }) {
  const modal = new Modal(app);
  modal.setTitle(opts.title);
  modal.contentEl.createEl("p", { text: opts.text });
  const buttons = modal.contentEl.createDiv({ cls: "modal-button-container" });
  const ok = buttons.createEl("button", { cls: "mod-warning", text: opts.confirm });
  ok.onclick = () => {
    modal.close();
    opts.onConfirm();
  };
  buttons.createEl("button", { text: "Cancel" }).onclick = () => modal.close();
  modal.open();
  window.setTimeout(() => ok.focus(), 0);
}

const dateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

/** "2026-11-29" → "Nov 29, 2026" (in the system's language). */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? dateFormat.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : iso;
}
