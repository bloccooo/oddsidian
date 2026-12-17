// The tag picker over a tags cell: chosen tags as pills, a search box, and the list of tags
// (or "Add" for a new one). Arrows move, Enter picks, Backspace removes the last, Tab goes on.
import { setIcon } from "obsidian";
import {
  type Column,
  type Row,
  type Table,
  type TagOption,
  findColumn,
  findRow,
  newOptionId,
  nextTagColor,
  setCell
} from "@oddsidian/shared/table";
import type { CellHost } from "./cell-editors";
import { cellKey } from "./navigation";
import { Popover } from "./popover";
import { createPill } from "./ui";

export interface TagPickerHost extends CellHost {
  readonly table: Table;
  /** One undoable edit, saved and redrawn. */
  change(fn: () => void): void;
  /** The column panel (to rename, recolour or delete tags). */
  editColumn(colId: string): void;
}

type Item = { kind: "option"; opt: TagOption } | { kind: "create"; name: string };

export class TagPicker {
  private readonly key: string;
  private readonly before: string[];
  private selected: string[];
  /** Tags typed here that don't exist yet: added to the column only if still picked at the end. */
  private readonly created: TagOption[] = [];
  private cancelled = false;
  private items: Item[] = [];
  private active = 0;
  private readonly pop: Popover;
  private readonly pills: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;

  constructor(
    private readonly host: TagPickerHost,
    private readonly td: HTMLElement,
    private readonly row: Row,
    private readonly col: Column,
    /** Typed on the selected cell: goes in the search box. */
    typed = ""
  ) {
    this.key = cellKey(row.id, col.id);
    this.before = Array.isArray(row.cells[col.id]) ? [...(row.cells[col.id] as string[])] : [];
    this.selected = [...this.before];
    td.addClass("is-editing");

    this.pop = new Popover({
      anchor: td,
      cls: "odd-table-tag-picker",
      kind: "cell",
      placement: "over",
      minWidth: Math.max(td.offsetWidth, 260),
      onClose: () => this.save()
    });
    const top = this.pop.el.createDiv({ cls: "odd-table-tag-top" });
    this.pills = top.createDiv({ cls: "odd-table-tag-chosen" });
    this.input = top.createEl("input", {
      type: "text",
      cls: "odd-table-tag-search",
      attr: { placeholder: col.single ? "Pick or add a tag…" : "Pick or add tags…" }
    });
    this.list = this.pop.el.createDiv({ cls: "odd-table-tag-list" });

    this.input.addEventListener("input", () => {
      this.active = 0;
      this.drawList();
    });
    this.input.addEventListener("keydown", (e) => this.onKey(e));
    host.editing({
      key: this.key,
      finish: (commit) => {
        if (!commit) this.cancelled = true;
        this.pop.close();
      }
    });
    this.input.value = typed;
    this.redraw();
    this.pop.place();
    this.input.focus();
  }

  private options(): TagOption[] {
    return [...this.col.options, ...this.created];
  }

  private redraw() {
    this.drawPills();
    this.drawList();
  }

  private drawPills() {
    this.pills.empty();
    for (const id of this.selected) {
      const opt = this.options().find((o) => o.id === id);
      if (!opt) continue;
      const pill = createPill(this.pills, opt);
      const x = pill.createSpan({ cls: "odd-table-pill-remove", attr: { "aria-label": "Remove" } });
      setIcon(x, "x");
      x.addEventListener("mousedown", (e) => {
        e.preventDefault();
        this.selected = this.selected.filter((s) => s !== id);
        this.redraw();
      });
    }
  }

  private highlight() {
    this.list
      .querySelectorAll(".odd-table-tag-item.is-choice")
      .forEach((el, i) => el.toggleClass("is-selected", i === this.active));
  }

  private drawList() {
    const { list } = this;
    list.empty();
    const q = this.input.value.trim();
    const ql = q.toLowerCase();
    const options = this.options();
    this.items = options
      .filter((o) => !ql || o.name.toLowerCase().includes(ql))
      .map((opt) => ({ kind: "option" as const, opt }));
    if (q && !options.some((o) => o.name.toLowerCase() === ql)) this.items.push({ kind: "create", name: q });
    this.active = Math.min(this.active, Math.max(0, this.items.length - 1));
    if (!this.items.length) {
      list.createDiv({
        cls: "odd-table-tag-hint",
        text: options.length ? "No tag matches." : "No tags yet: type one."
      });
    }
    this.items.forEach((it, i) => this.drawItem(it, i, options));
    this.highlight();
    const edit = list.createDiv({ cls: "odd-table-tag-item odd-table-tag-edit" });
    setIcon(edit.createSpan({ cls: "odd-table-tag-edit-icon" }), "pencil");
    edit.createSpan({ text: "Edit tags…" });
    edit.addEventListener("mousedown", (e) => {
      e.preventDefault();
      this.pop.close();
      this.host.editColumn(this.col.id);
    });
  }

  private drawItem(it: Item, i: number, options: TagOption[]) {
    const el = this.list.createDiv({ cls: "odd-table-tag-item is-choice" });
    if (it.kind === "create") {
      el.createSpan({ cls: "odd-table-tag-add", text: "Add" });
      createPill(el, { name: it.name, color: nextTagColor(options) });
    } else {
      createPill(el, it.opt);
      if (this.selected.includes(it.opt.id)) setIcon(el.createSpan({ cls: "odd-table-tag-check" }), "check");
    }
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      this.choose(it);
    });
    el.addEventListener("mousemove", () => {
      if (this.active !== i) {
        this.active = i;
        this.highlight();
      }
    });
  }

  private choose(it: Item) {
    let id: string;
    if (it.kind === "create") {
      const options = this.options();
      const opt: TagOption = { id: newOptionId(options), name: it.name, color: nextTagColor(options) };
      this.created.push(opt);
      id = opt.id;
    } else id = it.opt.id;
    this.input.value = "";
    if (this.col.single) {
      this.selected = this.selected[0] === id ? [] : [id];
      this.pop.close();
      return;
    }
    this.selected = this.selected.includes(id) ? this.selected.filter((s) => s !== id) : [...this.selected, id];
    this.redraw();
    this.input.focus();
  }

  private onKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    const { items } = this;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) this.active = (this.active + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      this.highlight();
    } else if (e.key === "Enter") {
      e.preventDefault();
      const it = items[this.active];
      if (it) this.choose(it);
      else this.pop.close();
    } else if (e.key === "Backspace" && !this.input.value && this.selected.length) {
      this.selected = this.selected.slice(0, -1);
      this.redraw();
    } else if (e.key === "Tab") {
      e.preventDefault();
      this.host.moveTo(this.row.id, this.col.id, e.shiftKey ? "left" : "right", () => this.pop.close());
    }
  }

  /** The picker closed: saves the tags (and new tags into the column), unless cancelled or unchanged. */
  private save() {
    const { host, row, col, selected, before } = this;
    host.endEdit(this.key);
    const same = selected.length === before.length && selected.every((id, i) => before[i] === id);
    const added = this.created.filter((o) => selected.includes(o.id));
    if (this.cancelled || (same && !added.length)) {
      host.settle(() => this.td.removeClass("is-editing"));
      return;
    }
    if (!added.length) return host.setValue(row.id, col.id, selected);
    host.change(() => {
      const c = findColumn(host.table, col.id);
      const r = findRow(host.table, row.id);
      if (!c || !r) return;
      c.options.push(...added);
      setCell(r, c, selected);
    });
  }
}
