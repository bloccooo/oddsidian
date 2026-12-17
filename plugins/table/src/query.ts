// Sort, filter and group: which rows the view shows, in which order (tags in the order of
// the column's list, which can be reordered). Pure, unit-tested.
import { plainText } from "@oddsidian/shared/table";
import {
  type CellValue,
  type Column,
  type ColumnType,
  type FilterOp,
  type FilterRule,
  type Row,
  type SortRule,
  type Table,
  type TagColor,
  type TagOption,
  findColumn,
  isEmptyValue
} from "@oddsidian/shared/table";

export const OP_LABELS: Record<FilterOp, string> = {
  contains: "contains",
  "not-contains": "doesn't contain",
  is: "is",
  "is-not": "is not",
  empty: "is empty",
  "not-empty": "is not empty",
  checked: "is checked",
  unchecked: "is not checked",
  has: "has",
  "not-has": "doesn't have",
  before: "is before",
  after: "is after"
};

/** Operators that don't need a value. */
export const VALUELESS_OPS: FilterOp[] = ["empty", "not-empty", "checked", "unchecked"];

export function defaultOp(type: ColumnType): FilterOp {
  return type === "checkbox" ? "checked" : type === "tags" ? "has" : type === "date" ? "is" : "contains";
}

/** Plain text of a cell, lowercased, for text matching. */
function cellPlain(row: Row, col: Column): string {
  const v = row.cells[col.id];
  if (typeof v !== "string") return "";
  return (col.type === "text" || col.type === "longtext" ? plainText(v) : v).toLowerCase();
}

export function matchesRule(row: Row, col: Column, rule: FilterRule): boolean {
  const v = row.cells[col.id];
  const empty = isEmptyValue(v);
  const needle = rule.value.trim().toLowerCase();
  switch (rule.op) {
    case "empty":
      return empty;
    case "not-empty":
      return !empty;
    case "checked":
      return v === true;
    case "unchecked":
      return v !== true;
  }
  // Rules still being typed (no value yet) don't hide anything.
  if (!needle) return true;
  switch (rule.op) {
    case "contains":
      return cellPlain(row, col).includes(needle);
    case "not-contains":
      return !cellPlain(row, col).includes(needle);
    case "is":
      return cellPlain(row, col) === needle;
    case "is-not":
      return cellPlain(row, col) !== needle;
    case "has":
      return Array.isArray(v) && v.includes(rule.value);
    case "not-has":
      return !(Array.isArray(v) && v.includes(rule.value));
    case "before":
      return typeof v === "string" && v < rule.value;
    case "after":
      return typeof v === "string" && v > rule.value;
  }
  return true;
}

export function filterRows(t: Table, rows: Row[]): Row[] {
  const rules = t.view.filter.flatMap((rule) => {
    const col = findColumn(t, rule.col);
    return col ? [{ rule, col }] : [];
  });
  if (!rules.length) return rows;
  return rows.filter((row) => rules.every(({ rule, col }) => matchesRule(row, col, rule)));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Compares two non-empty values of a column. */
function compareValues(a: CellValue, b: CellValue, col: Column): number {
  switch (col.type) {
    case "checkbox":
      return Number(a === true) - Number(b === true);
    case "tags": {
      const idx = (v: CellValue) =>
        (Array.isArray(v) ? v : []).map((id) => col.options.findIndex((o) => o.id === id)).sort((x, y) => x - y);
      const x = idx(a);
      const y = idx(b);
      for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
      return x.length - y.length;
    }
    case "date":
      return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
    default:
      return collator.compare(plainText(String(a)), plainText(String(b)));
  }
}

export function sortRows(t: Table, rows: Row[], rules: SortRule[] = t.view.sort): Row[] {
  const active = rules.flatMap((r) => {
    const col = findColumn(t, r.col);
    return col ? [{ col, desc: r.desc }] : [];
  });
  if (!active.length) return rows;
  return [...rows].sort((ra, rb) => {
    for (const { col, desc } of active) {
      const a = ra.cells[col.id];
      const b = rb.cells[col.id];
      const ea = isEmptyValue(a);
      const eb = isEmptyValue(b);
      // Empty cells always go last, whatever the direction (except for checkboxes: unchecked is a value).
      if (col.type !== "checkbox" && (ea || eb)) {
        if (ea && eb) continue;
        return ea ? 1 : -1;
      }
      const c = compareValues(a ?? false, b ?? false, col);
      if (c) return desc ? -c : c;
    }
    return 0;
  });
}

export interface RowGroup {
  /** Stable key (for collapsing). "" when not grouped. */
  key: string;
  label: string;
  /** Tag colour when grouped by tags. */
  color: TagColor | null;
  /** Cells a new row created in this group starts with. */
  cells: Record<string, CellValue>;
  rows: Row[];
}

export interface Arranged {
  groups: RowGroup[];
  grouped: Column | undefined;
  total: number;
  shown: number;
}

/** Group key of a row; tags rows go to the group of their first tag (in option order). */
function groupOf(row: Row, col: Column): { key: string; value: CellValue | undefined } {
  const v = row.cells[col.id];
  if (isEmptyValue(v)) return { key: "", value: undefined };
  switch (col.type) {
    case "checkbox":
      return { key: "yes", value: true };
    case "tags": {
      const first = col.options.find((o) => (v as string[]).includes(o.id));
      return first ? { key: first.id, value: [first.id] } : { key: "", value: undefined };
    }
    case "date":
      return { key: String(v), value: v };
    default:
      return { key: plainText(String(v)).trim().toLowerCase(), value: v };
  }
}

/** Filtered, sorted and grouped rows, ready to draw. */
export function arrange(t: Table): Arranged {
  const shownRows = sortRows(t, filterRows(t, t.rows));
  const col = findColumn(t, t.view.group);
  const base = { total: t.rows.length, shown: shownRows.length, grouped: col };
  if (!col) return { ...base, groups: [{ key: "", label: "", color: null, cells: {}, rows: shownRows }] };

  const byKey = new Map<string, RowGroup>();
  const ensure = (key: string, label: string, value: CellValue | undefined, color: TagColor | null = null) => {
    let g = byKey.get(key);
    if (!g) {
      g = { key, label, color, cells: value === undefined ? {} : { [col.id]: value }, rows: [] };
      byKey.set(key, g);
    }
    return g;
  };

  if (col.type === "tags") for (const o of col.options) ensure(o.id, o.name || "Untitled", [o.id], o.color);
  if (col.type === "checkbox") {
    ensure("", `Not ${col.name || "checked"}`, undefined);
    ensure("yes", col.name || "Checked", true);
  }
  for (const row of shownRows) {
    const { key, value } = groupOf(row, col);
    const label = key === "" ? `No ${col.name || "value"}` : typeof value === "string" ? plainText(value).trim() : key;
    ensure(key, label, value).rows.push(row);
  }

  let groups = [...byKey.values()];
  if (col.type === "text" || col.type === "longtext" || col.type === "date") {
    groups.sort((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : collator.compare(a.key, b.key)));
  } else if (col.type === "tags") {
    // Option order, "No …" last; an empty "No …" group is left out.
    groups = groups
      .filter((g) => g.key !== "" || g.rows.length)
      .sort((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : 0));
  }
  // No rows to show and no fixed groups (text or date column, tags without options): one empty
  // group anyway, so the table still has a "New row" button.
  if (!groups.length) groups = [ensure("", `No ${col.name || "value"}`, undefined)];
  return { ...base, groups };
}

/** The tags with `id` moved next to `targetId` (before it, or after it when `after`). */
export function moveOption(opts: TagOption[], id: string, targetId: string, after: boolean): TagOption[] {
  const item = opts.find((o) => o.id === id);
  if (!item || id === targetId) return opts;
  const rest = opts.filter((o) => o.id !== id);
  const j = rest.findIndex((o) => o.id === targetId);
  if (j < 0) return opts;
  rest.splice(after ? j + 1 : j, 0, item);
  return rest;
}

/**
 * Puts a row in another group by changing its value in the grouped column. Tags: the tag of the
 * group it leaves is swapped for the target's (its other tags stay); "No …" empties the cell.
 */
export function moveToGroup(t: Table, row: Row, fromKey: string, to: RowGroup) {
  const col = findColumn(t, t.view.group);
  if (!col || fromKey === to.key) return;
  const target = to.cells[col.id];
  if (target === undefined) {
    delete row.cells[col.id];
    return;
  }
  if (col.type === "tags") {
    const current = Array.isArray(row.cells[col.id]) ? (row.cells[col.id] as string[]) : [];
    const kept = current.filter((id) => id !== fromKey && id !== to.key);
    row.cells[col.id] = [to.key, ...kept];
    return;
  }
  row.cells[col.id] = target;
}
