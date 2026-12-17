// Editing a cell in place: text, long text (in a panel over the cell) and date. Tags have their
// own picker (tag-picker.ts); a checkbox just flips.
import { type App, Platform, setIcon } from "obsidian";
import { type CellValue, type Column, type Row, linesOf } from "@oddsidian/shared/table";
import { type Move, cellKey, moveOf } from "./navigation";
import { Popover } from "./popover";
import { LinkSuggest } from "./suggest";

/** The long-text editor grows with its text up to this height, then scrolls. */
const LONGTEXT_MAX_PX = 420;
/** A date `change` this soon after a key press was typed, not picked in the calendar. */
const AFTER_KEY_MS = 300;

/**
 * Where the text cursor starts: at the `end` (a click), `all` the text selected (Enter, Tab), or
 * the text replaced by what was `typed` on the selected cell.
 */
export type EditStart = "end" | "all" | { typed: string };

/** Puts the cursor in a cell editor that has its text already. */
function placeCursor(el: HTMLInputElement | HTMLTextAreaElement, start: EditStart) {
  el.focus();
  if (start === "all") el.select();
  else el.setSelectionRange(el.value.length, el.value.length);
}

/** The editor open on a cell. `finish` closes it (saving, or not). */
export interface Editing {
  key: string;
  finish: (commit: boolean) => void;
}

/** What the editors need from the table view. */
export interface CellHost {
  readonly app: App;
  /** Path of the table file, for link suggestions. */
  sourcePath(): string;
  /** An editor opened: Escape, a redraw or another cell closes it through `finish`. */
  editing(e: Editing): void;
  /** The editor is closing, before saving (see `TableView.endEdit`). */
  endEdit(key: string): void;
  /** After an edit that saved nothing: redraw what's needed, else `fallback`. */
  settle(fallback: () => void): void;
  setValue(rowId: string, colId: string, value: CellValue | undefined): void;
  redrawCell(rowId: string, colId: string): void;
  /** Closes this editor (`close`) and opens the next cell's. */
  moveTo(rowId: string, colId: string, move: Move, close: () => void): void;
}

/** Enter / Tab in an inline editor: closes it, saving, and goes on. True if the key was a move. */
function moveKey(host: CellHost, e: KeyboardEvent, row: Row, col: Column, finish: (commit: boolean) => void) {
  const move = moveOf(e);
  if (!move) return false;
  e.preventDefault();
  host.moveTo(row.id, col.id, move, () => finish(true));
  return true;
}

const textOf = (row: Row, col: Column) => (typeof row.cells[col.id] === "string" ? (row.cells[col.id] as string) : "");

export function editText(host: CellHost, td: HTMLElement, row: Row, col: Column, start: EditStart = "end") {
  const key = cellKey(row.id, col.id);
  const original = textOf(row, col);
  td.empty();
  td.addClass("is-editing");
  // A column showing several lines: a box that wraps and grows, so the row doesn't jump while typing.
  const wraps = linesOf(col) > 1;
  const input = wraps
    ? td.createEl("textarea", { cls: "odd-table-input odd-table-input-wrap", attr: { rows: "1" } })
    : td.createEl("input", { type: "text", cls: "odd-table-input" });
  input.value = typeof start === "object" ? start.typed : original;
  if (input instanceof HTMLTextAreaElement) {
    const grow = () => {
      input.style.height = "auto";
      input.style.height = `${input.scrollHeight}px`;
    };
    input.addEventListener("input", grow);
    window.setTimeout(grow, 0);
  }
  const suggest = new LinkSuggest(host.app, input, () => host.sourcePath());
  let done = false;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    suggest.close();
    host.endEdit(key);
    const value = input.value.trim();
    if (commit && value !== original) host.setValue(row.id, col.id, value);
    else host.settle(() => host.redrawCell(row.id, col.id));
  };
  host.editing({ key, finish });
  (input as HTMLElement).addEventListener("keydown", (e) => {
    if (e.isComposing || moveKey(host, e, row, col, finish)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
  placeCursor(input, start);
}

export function editLongText(host: CellHost, td: HTMLElement, row: Row, col: Column, start: EditStart = "end") {
  const key = cellKey(row.id, col.id);
  const original = textOf(row, col);
  td.addClass("is-editing");
  const holder: { ta?: HTMLTextAreaElement; suggest?: LinkSuggest } = {};
  const pop = new Popover({
    anchor: td,
    cls: "odd-table-longtext",
    kind: "cell",
    placement: "over",
    minWidth: Math.max(td.offsetWidth, 340),
    onClose: () => {
      holder.suggest?.close();
      host.endEdit(key);
      const value = (holder.ta?.value ?? original).replace(/\s+$/, "");
      if (value !== original) host.setValue(row.id, col.id, value);
      else host.settle(() => td.removeClass("is-editing"));
    }
  });
  const ta = pop.el.createEl("textarea", { cls: "odd-table-longtext-input", attr: { placeholder: "Write here…" } });
  holder.ta = ta;
  ta.value = typeof start === "object" ? start.typed : original;
  holder.suggest = new LinkSuggest(host.app, ta, () => host.sourcePath());
  const mod = Platform.isMacOS ? "⌘" : "Ctrl";
  pop.el.createDiv({ cls: "odd-table-longtext-hint", text: `${mod}+Enter or click outside to finish` });
  const grow = () => {
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight + 2, LONGTEXT_MAX_PX)}px`;
  };
  ta.addEventListener("input", grow);
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      pop.close();
    } else if (e.key === "Tab") {
      e.preventDefault();
      host.moveTo(row.id, col.id, e.shiftKey ? "left" : "right", () => pop.close());
    }
  });
  host.editing({
    key,
    finish: (commit) => {
      if (!commit) ta.value = original;
      pop.close();
    }
  });
  grow();
  pop.place();
  placeCursor(ta, start);
}

export function editDate(host: CellHost, td: HTMLElement, row: Row, col: Column) {
  const key = cellKey(row.id, col.id);
  const original = textOf(row, col);
  td.empty();
  td.addClass("is-editing");
  const wrap = td.createDiv({ cls: "odd-table-date-edit" });
  const input = wrap.createEl("input", { type: "date", cls: "odd-table-input" });
  input.value = original;
  const clear = wrap.createDiv({ cls: "odd-table-date-clear clickable-icon", attr: { "aria-label": "Clear" } });
  setIcon(clear, "x");
  let done = false;
  let lastKey = 0;
  const finish = (commit: boolean) => {
    if (done) return;
    done = true;
    host.endEdit(key);
    if (commit && input.value !== original) host.setValue(row.id, col.id, input.value || undefined);
    else host.settle(() => host.redrawCell(row.id, col.id));
  };
  host.editing({ key, finish });
  clear.addEventListener("mousedown", (e) => {
    e.preventDefault();
    input.value = "";
    finish(true);
  });
  input.addEventListener("keydown", (e) => {
    lastKey = Date.now();
    if (moveKey(host, e, row, col, finish)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }
  });
  // A day picked in the calendar (not typed) is final.
  input.addEventListener("change", () => {
    if (input.value && Date.now() - lastKey > AFTER_KEY_MS) finish(true);
  });
  input.addEventListener("blur", () => finish(true));
  input.focus();
  try {
    input.showPicker();
  } catch {
    // not allowed without a user gesture in some cases; typing still works
  }
}
