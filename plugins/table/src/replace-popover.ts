// The Find and replace panel of a text column (its ⋯ menu). The replacing itself: replace.ts.
import { type App, Notice, Platform } from "obsidian";
import type { Column, Table } from "@oddsidian/shared/table";
import { Popover } from "./popover";
import { type Matches, countMatches, replaceInColumn } from "./replace";

export interface ReplaceHost {
  readonly app: App;
  readonly table: Table;
  /** One undoable edit, saved and redrawn. */
  change(fn: () => void): void;
  /** Ids of the rows that pass the filters (hidden ones aren't touched). */
  filteredRows(): string[];
}

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : word === "match" ? "matches" : `${word}s`}`;

export function openReplacePopover(host: ReplaceHost, anchor: HTMLElement, col: Column) {
  const pop = new Popover({ anchor, cls: "odd-table-colpop odd-table-replace", kind: "column", minWidth: 280 });
  pop.el.createDiv({ cls: "odd-table-colpop-label", text: `Find and replace in “${col.name || "Untitled"}”` });
  const field = (placeholder: string) =>
    pop.el.createEl("input", {
      type: "text",
      cls: "odd-table-colpop-name",
      attr: { placeholder, spellcheck: "false" }
    });
  const find = field("Find");
  const replacement = field("Replace with (empty: remove)");

  let matchCase = false;
  const caseRow = pop.el.createDiv({ cls: "odd-table-colpop-toggle" });
  caseRow.createSpan({ text: "Match capitals" });
  const toggle = caseRow.createDiv({ cls: "checkbox-container" });
  toggle.addEventListener("click", () => {
    matchCase = !matchCase;
    toggle.toggleClass("is-enabled", matchCase);
    update();
  });

  const footer = pop.el.createDiv({ cls: "odd-table-replace-footer" });
  const status = footer.createDiv({ cls: "odd-table-replace-status" });
  const button = footer.createEl("button", { cls: "mod-cta", text: "Replace all" });

  const found = () => countMatches(host.table, col.id, host.filteredRows(), find.value, matchCase);
  const update = () => {
    const m = found();
    status.setText(
      !find.value ? "" : m.count ? `${plural(m.count, "match")} in ${plural(m.rows, "row")}` : "No matches"
    );
    button.disabled = !m.count;
  };
  const run = () => {
    if (!found().count) return;
    let done: Matches = { count: 0, rows: 0 };
    host.change(
      () => (done = replaceInColumn(host.table, col.id, host.filteredRows(), find.value, replacement.value, matchCase))
    );
    const undo = Platform.isMacOS ? "⌘Z" : "Ctrl+Z";
    new Notice(`Replaced ${plural(done.count, "match")} in ${plural(done.rows, "row")}. ${undo} to undo.`);
    update();
  };

  find.addEventListener("input", update);
  for (const input of [find, replacement]) {
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        run();
      }
    });
  }
  button.addEventListener("click", run);
  update();
  find.focus();
}
