// The Sort and Filter panels of the toolbar. Every change is one undoable edit, applied at once.
import { type Debouncer, DropdownComponent, ExtraButtonComponent, TextComponent, debounce, setIcon } from "obsidian";
import {
  type Column,
  type FilterRule,
  OPS_BY_TYPE,
  type SortRule,
  type Table,
  findColumn
} from "@oddsidian/shared/table";
import { Popover } from "./popover";
import { OP_LABELS, VALUELESS_OPS, defaultOp } from "./query";

/** A filter's text value is saved this long after typing stops. */
const FILTER_TYPING_MS = 250;

export interface RulesHost {
  readonly table: Table;
  /** One undoable edit, saved and redrawn. */
  change(fn: () => void): void;
}

/**
 * Edits one rule, found by identity: the list may have changed since the panel was drawn (a rule
 * removed, the file reloaded). Does nothing if the rule is gone.
 */
function editRule<R>(host: RulesHost, rules: () => R[], rule: R, fn: (rules: R[], i: number) => void) {
  const list = rules();
  const i = list.indexOf(rule);
  if (i >= 0) host.change(() => fn(list, i));
}

function columnDropdown(host: RulesHost, parent: HTMLElement, value: string, onChange: (id: string) => void) {
  const d = new DropdownComponent(parent);
  for (const c of host.table.columns) d.addOption(c.id, c.name || "Untitled");
  d.setValue(value).onChange(onChange);
  return d;
}

function removeButton(parent: HTMLElement, onClick: () => void) {
  new ExtraButtonComponent(parent).setIcon("x").setTooltip("Remove").onClick(onClick);
}

function addLine(parent: HTMLElement, text: string, onClick: () => void) {
  const add = parent.createDiv({ cls: "odd-table-rules-add" });
  setIcon(add.createSpan({ cls: "odd-table-rules-add-icon" }), "plus");
  add.createSpan({ text });
  add.onclick = onClick;
}

export function openSortPopover(host: RulesHost, anchor: HTMLElement) {
  const pop = new Popover({ anchor, cls: "odd-table-rules", kind: "sort", minWidth: 340 });
  const sortRules = () => host.table.view.sort;
  const edit = (rule: SortRule, fn: (rules: SortRule[], i: number) => void) => editRule(host, sortRules, rule, fn);
  const draw = () => {
    pop.el.empty();
    const rules = sortRules();
    if (!rules.length) pop.el.createDiv({ cls: "odd-table-rules-empty", text: "Rows are in the order you gave them." });
    for (const rule of rules) {
      const line = pop.el.createDiv({ cls: "odd-table-rule" });
      columnDropdown(host, line, rule.col, (id) => {
        edit(rule, (rs, i) => (rs[i]!.col = id));
        draw();
      });
      new DropdownComponent(line)
        .addOption("asc", "Ascending")
        .addOption("desc", "Descending")
        .setValue(rule.desc ? "desc" : "asc")
        .onChange((d) => edit(rule, (rs, i) => (rs[i]!.desc = d === "desc")));
      removeButton(line, () => {
        edit(rule, (rs, i) => rs.splice(i, 1));
        draw();
      });
    }
    const unused = host.table.columns.find((c) => !rules.some((r) => r.col === c.id));
    if (unused) {
      addLine(pop.el, "Add a sort", () => {
        host.change(() => host.table.view.sort.push({ col: unused.id, desc: false }));
        draw();
      });
    }
  };
  draw();
}

export function openFilterPopover(host: RulesHost, anchor: HTMLElement) {
  // Text values are saved a moment after typing stops: save what's waiting before redrawing or closing.
  let waiting: Debouncer<[string], void>[] = [];
  const flush = () => {
    for (const d of waiting) d.run();
    waiting = [];
  };
  const pop = new Popover({ anchor, cls: "odd-table-rules", kind: "filter", minWidth: 420, onClose: flush });
  const filterRules = () => host.table.view.filter;
  const edit = (rule: FilterRule, fn: (rules: FilterRule[], i: number) => void) =>
    editRule(host, filterRules, rule, fn);
  const draw = () => {
    flush();
    pop.el.empty();
    const rules = filterRules();
    if (!rules.length) pop.el.createDiv({ cls: "odd-table-rules-empty", text: "Every row is shown." });
    if (rules.length > 1) pop.el.createDiv({ cls: "odd-table-rules-empty", text: "Rows must match all of these." });
    for (const rule of rules) {
      const col = findColumn(host.table, rule.col);
      if (!col) continue;
      const line = pop.el.createDiv({ cls: "odd-table-rule" });
      columnDropdown(host, line, rule.col, (id) => {
        const next = findColumn(host.table, id);
        if (!next) return;
        edit(rule, (rs, i) => (rs[i] = { col: id, op: defaultOp(next.type), value: "" }));
        draw();
      });
      const ops = new DropdownComponent(line);
      for (const op of OPS_BY_TYPE[col.type]) ops.addOption(op, OP_LABELS[op]);
      ops.setValue(rule.op).onChange((op) => {
        edit(rule, (rs, i) => (rs[i]!.op = op as FilterRule["op"]));
        draw();
      });
      if (!VALUELESS_OPS.includes(rule.op)) {
        const d = filterValue(line, col, rule.value, (v) => edit(rule, (rs, i) => (rs[i]!.value = v)));
        if (d) waiting.push(d);
      }
      removeButton(line, () => {
        edit(rule, (rs, i) => rs.splice(i, 1));
        draw();
      });
    }
    const first = host.table.columns[0];
    if (first) {
      addLine(pop.el, "Add a filter", () => {
        host.change(() => host.table.view.filter.push({ col: first.id, op: defaultOp(first.type), value: "" }));
        draw();
      });
    }
  };
  draw();
}

/** The value box of a filter rule. Returns the text box's delayed save, if there is one. */
function filterValue(
  line: HTMLElement,
  col: Column,
  value: string,
  set: (v: string) => void
): Debouncer<[string], void> | null {
  if (col.type === "tags") {
    const d = new DropdownComponent(line).addOption("", "Choose a tag…");
    for (const o of col.options) d.addOption(o.id, o.name || "Untitled");
    d.setValue(value).onChange(set);
    return null;
  }
  if (col.type === "date") {
    const input = line.createEl("input", { type: "date", cls: "odd-table-rule-date" });
    input.value = value;
    input.addEventListener("change", () => set(input.value));
    return null;
  }
  const t = new TextComponent(line).setPlaceholder("Value").setValue(value);
  t.inputEl.addClass("odd-table-rule-text");
  const save = debounce((v: string) => set(v), FILTER_TYPING_MS, true);
  t.onChange(save);
  return save;
}
