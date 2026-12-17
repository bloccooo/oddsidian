// The .table file format and the edits made to it. Pure: no Obsidian imports, unit-tested.
//
// One JSON object per line, so git merges teammates' edits to different rows or columns:
//
//   {"oddTable":1}
//   {"column":"c4f1a2","name":"Task","type":"text"}
//   {"column":"c9k2m0","name":"Status","type":"tags","options":[{"id":"o1x8","name":"Todo","color":"blue"}]}
//   {"row":"r8f2k1","c4f1a2":"Fix [[Player controller]] jitter","c9k2m0":["o1x8"]}
//   {"view":{"sort":[],"filter":[],"group":null,"widths":{"c4f1a2":320}}}
//
// Line order is column order and row order. Empty cells are left out of a row's line.

export const FORMAT_VERSION = 1;

/**
 * Adding a type? Raise FORMAT_VERSION too: an older Odd Tables reads an unknown type as text and
 * drops its values on the next edit, while a newer version number makes it refuse the file
 * instead (format.test.ts checks the two stay in step).
 */
export const COLUMN_TYPES = ["text", "longtext", "checkbox", "tags", "date"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

export const TAG_COLORS = ["gray", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"] as const;
export type TagColor = (typeof TAG_COLORS)[number];

export interface TagOption {
  id: string;
  name: string;
  color: TagColor;
}

export interface Column {
  id: string;
  name: string;
  type: ColumnType;
  /** Tags columns only: the choices, in display order. */
  options: TagOption[];
  /** Tags columns only: at most one tag per row. */
  single: boolean;
  /** Text and long text only: lines shown before the text is cut off (rows grow to fit). 1 if absent. */
  lines?: number;
}

/** text / longtext / date ("YYYY-MM-DD"): string. checkbox: true. tags: option ids. */
export type CellValue = string | boolean | string[];

export interface Row {
  id: string;
  cells: Record<string, CellValue>;
  /** Made taller by hand (pixels). Text that needs more room still makes it taller. */
  height?: number;
}

export type FilterOp =
  | "contains"
  | "not-contains"
  | "is"
  | "is-not"
  | "empty"
  | "not-empty"
  | "checked"
  | "unchecked"
  | "has"
  | "not-has"
  | "before"
  | "after";

export interface SortRule {
  col: string;
  desc: boolean;
}

export interface FilterRule {
  col: string;
  op: FilterOp;
  value: string;
}

/** Shared by the whole team (it's in the file). */
export interface ViewState {
  sort: SortRule[];
  filter: FilterRule[];
  group: string | null;
  widths: Record<string, number>;
}

export interface Table {
  columns: Column[];
  rows: Row[];
  view: ViewState;
}

export class TableFormatError extends Error {}

/** Most lines a text column can show, and the tallest a row can be dragged (pixels). */
export const MAX_LINES = 50;
export const MAX_ROW_HEIGHT = 1000;

/** Lines shown in a column's cells: 1 unless a text / long text column says more. */
export function linesOf(col: Pick<Column, "type" | "lines">): number {
  if (col.type !== "text" && col.type !== "longtext") return 1;
  const n = Math.round(col.lines ?? 1);
  return Number.isFinite(n) ? Math.max(1, Math.min(MAX_LINES, n)) : 1;
}

/** A column as stored: tag settings only on tags columns, `lines` only on text columns above 1. */
function cleanColumn(col: Column): Column {
  const clean: Column = {
    ...col,
    options: col.type === "tags" ? col.options.map((o) => ({ ...o })) : [],
    single: col.type === "tags" && col.single
  };
  const lines = linesOf(col);
  if (lines > 1) clean.lines = lines;
  else delete clean.lines;
  return clean;
}

function rowHeight(h: unknown): number | undefined {
  return typeof h === "number" && Number.isFinite(h) && h > 0 ? Math.min(MAX_ROW_HEIGHT, Math.round(h)) : undefined;
}

// ---------- ids ----------

function randomId(prefix: string, taken: Set<string>): string {
  for (;;) {
    const id = prefix + Math.random().toString(36).slice(2, 8).padEnd(6, "0");
    if (!taken.has(id)) return id;
  }
}

export const newRowId = (t: Table) => randomId("r", new Set(t.rows.map((r) => r.id)));
export const newColumnId = (t: Table) => randomId("c", new Set(t.columns.map((c) => c.id)));
export const newOptionId = (options: TagOption[]) => randomId("o", new Set(options.map((o) => o.id)));

/** A colour for the next new tag option, cycling through the palette (gray last). */
export function nextTagColor(options: TagOption[]): TagColor {
  const palette = TAG_COLORS.slice(1);
  return palette[options.length % palette.length] ?? "blue";
}

// ---------- empty / new ----------

export function emptyView(): ViewState {
  return { sort: [], filter: [], group: null, widths: {} };
}

export function emptyTable(): Table {
  return { columns: [], rows: [], view: emptyView() };
}

export function makeColumn(t: Table, name: string, type: ColumnType): Column {
  return { id: newColumnId(t), name, type, options: [], single: false };
}

/** What a brand-new table file contains: a Name and a Tags column, three empty rows. */
export function newTable(): Table {
  const t = emptyTable();
  t.columns.push(makeColumn(t, "Name", "text"));
  t.columns.push(makeColumn(t, "Tags", "tags"));
  for (let i = 0; i < 3; i++) t.rows.push({ id: newRowId(t), cells: {} });
  return t;
}

// ---------- values ----------

export function isEmptyValue(v: CellValue | undefined | null): boolean {
  return v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Keeps a stored value only if it fits the column type (drops leftovers of merges or bad edits). */
export function normalizeValue(v: unknown, col: Column): CellValue | undefined {
  switch (col.type) {
    case "text":
    case "longtext": {
      const s = typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
      const clean = col.type === "text" ? s.replace(/\r?\n/g, " ") : s;
      return clean === "" ? undefined : clean;
    }
    case "checkbox":
      return v === true ? true : undefined;
    case "tags": {
      if (!Array.isArray(v)) return undefined;
      const known = new Set(col.options.map((o) => o.id));
      const ids = [...new Set(v.filter((x): x is string => typeof x === "string" && known.has(x)))];
      const kept = col.single ? ids.slice(0, 1) : ids;
      return kept.length ? kept : undefined;
    }
    case "date":
      return typeof v === "string" && DATE_RE.test(v) ? v : undefined;
  }
}

export function setCell(row: Row, col: Column, v: CellValue | undefined) {
  const clean = normalizeValue(v, col);
  if (clean === undefined) delete row.cells[col.id];
  else row.cells[col.id] = clean;
}

// ---------- parse / serialize ----------

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

function readColumn(o: Record<string, unknown>): Column {
  const type = COLUMN_TYPES.includes(o.type as ColumnType) ? (o.type as ColumnType) : "text";
  const options: TagOption[] = [];
  if (type === "tags" && Array.isArray(o.options)) {
    const seen = new Set<string>();
    for (const opt of o.options) {
      if (!isObject(opt) || typeof opt.id !== "string" || seen.has(opt.id)) continue;
      seen.add(opt.id);
      options.push({
        id: opt.id,
        name: typeof opt.name === "string" ? opt.name : "",
        color: TAG_COLORS.includes(opt.color as TagColor) ? (opt.color as TagColor) : "gray"
      });
    }
  }
  return cleanColumn({
    id: o.column as string,
    name: typeof o.name === "string" ? o.name : "",
    type,
    options,
    single: type === "tags" && o.single === true,
    lines: typeof o.lines === "number" ? o.lines : undefined
  });
}

function readView(o: unknown): ViewState {
  const view = emptyView();
  if (!isObject(o)) return view;
  if (Array.isArray(o.sort)) {
    for (const s of o.sort)
      if (isObject(s) && typeof s.col === "string") view.sort.push({ col: s.col, desc: s.desc === true });
  }
  if (Array.isArray(o.filter)) {
    for (const f of o.filter) {
      if (isObject(f) && typeof f.col === "string" && typeof f.op === "string") {
        view.filter.push({ col: f.col, op: f.op as FilterOp, value: typeof f.value === "string" ? f.value : "" });
      }
    }
  }
  if (typeof o.group === "string") view.group = o.group;
  if (isObject(o.widths)) {
    for (const [k, w] of Object.entries(o.widths)) if (typeof w === "number" && w > 0) view.widths[k] = Math.round(w);
  }
  return view;
}

/** Reads a .table file. Throws TableFormatError with a plain-language message if it can't. */
export function parseTable(text: string): Table {
  const t = emptyTable();
  const rawRows: Record<string, unknown>[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const s = line.trim();
    if (!s) return;
    if (/^(<<<<<<<|=======|>>>>>>>)/.test(s)) {
      throw new TableFormatError(
        `This table has two versions mixed together (line ${i + 1}). Run the command “Git sync: repair ` +
          "unfinished sync”, or open it as text and remove the lines starting with <<<<<<<, ======= and >>>>>>>."
      );
    }
    let o: unknown;
    try {
      o = JSON.parse(s);
    } catch {
      throw new TableFormatError(`Line ${i + 1} of this table is damaged.`);
    }
    if (!isObject(o)) throw new TableFormatError(`Line ${i + 1} of this table is damaged.`);
    if ("oddTable" in o) {
      if (typeof o.oddTable === "number" && o.oddTable > FORMAT_VERSION) {
        throw new TableFormatError(
          "This table was made by a newer version of Odd Tables. Update Odd Tables in Odd Manager."
        );
      }
    } else if (typeof o.column === "string") {
      if (!t.columns.some((c) => c.id === o.column)) t.columns.push(readColumn(o));
    } else if (typeof o.row === "string") {
      rawRows.push(o);
    } else if ("view" in o) {
      t.view = readView(o.view);
    }
  });

  const seenRows = new Set<string>();
  for (const o of rawRows) {
    let id = o.row as string;
    if (seenRows.has(id)) id = randomId("r", seenRows);
    seenRows.add(id);
    const row: Row = { id, cells: {} };
    const height = rowHeight(o.height);
    if (height) row.height = height;
    for (const col of t.columns) setCell(row, col, o[col.id] as CellValue);
    t.rows.push(row);
  }
  cleanView(t);
  return t;
}

export function serializeTable(t: Table): string {
  const lines = [JSON.stringify({ oddTable: FORMAT_VERSION })];
  for (const c of t.columns) {
    const o: Record<string, unknown> = { column: c.id, name: c.name, type: c.type };
    if (c.type === "tags") {
      if (c.single) o.single = true;
      o.options = c.options.map((x) => ({ id: x.id, name: x.name, color: x.color }));
    }
    if (linesOf(c) > 1) o.lines = linesOf(c);
    lines.push(JSON.stringify(o));
  }
  for (const r of t.rows) {
    const o: Record<string, unknown> = { row: r.id };
    for (const c of t.columns) {
      const v = r.cells[c.id];
      if (!isEmptyValue(v)) o[c.id] = v;
    }
    const height = rowHeight(r.height);
    if (height) o.height = height;
    lines.push(JSON.stringify(o));
  }
  const widths: Record<string, number> = {};
  for (const c of t.columns) {
    const w = t.view.widths[c.id];
    if (w) widths[c.id] = w;
  }
  lines.push(JSON.stringify({ view: { sort: t.view.sort, filter: t.view.filter, group: t.view.group, widths } }));
  return lines.join("\n") + "\n";
}

// ---------- edits ----------

export function findRow(t: Table, id: string) {
  return t.rows.find((r) => r.id === id);
}

export function findColumn(t: Table, id: string | null | undefined) {
  return id ? t.columns.find((c) => c.id === id) : undefined;
}

export function addRow(t: Table, index: number, cells: Record<string, CellValue> = {}): Row {
  const row: Row = { id: newRowId(t), cells: {} };
  for (const col of t.columns) if (col.id in cells) setCell(row, col, cells[col.id]);
  t.rows.splice(Math.max(0, Math.min(index, t.rows.length)), 0, row);
  return row;
}

export function duplicateRow(t: Table, id: string): Row | undefined {
  const i = t.rows.findIndex((r) => r.id === id);
  const src = t.rows[i];
  if (!src) return undefined;
  const row = addRow(t, i + 1, structuredClone(src.cells));
  if (src.height) row.height = src.height;
  return row;
}

export function deleteRow(t: Table, id: string) {
  t.rows = t.rows.filter((r) => r.id !== id);
}

/** Moves an item next to another one (before it, or after it when `after`). */
function moveItem<T extends { id: string }>(list: T[], id: string, targetId: string, after: boolean): T[] {
  if (id === targetId) return list;
  const item = list.find((x) => x.id === id);
  if (!item) return list;
  const rest = list.filter((x) => x.id !== id);
  const j = rest.findIndex((x) => x.id === targetId);
  if (j < 0) return list;
  rest.splice(after ? j + 1 : j, 0, item);
  return rest;
}

export function moveRow(t: Table, id: string, targetId: string, after: boolean) {
  t.rows = moveItem(t.rows, id, targetId, after);
}

export function moveColumn(t: Table, id: string, targetId: string, after: boolean) {
  t.columns = moveItem(t.columns, id, targetId, after);
}

export function insertColumn(t: Table, col: Column, index: number) {
  const clean = cleanColumn(col);
  t.columns.splice(Math.max(0, Math.min(index, t.columns.length)), 0, clean);
}

export function deleteColumn(t: Table, id: string) {
  t.columns = t.columns.filter((c) => c.id !== id);
  for (const r of t.rows) delete r.cells[id];
  delete t.view.widths[id];
  cleanView(t);
}

/** Plain text for a value (sorting, filtering, converting between types). */
export function valueToText(v: CellValue | undefined, col: Column): string {
  if (v === undefined) return "";
  switch (col.type) {
    case "checkbox":
      return v === true ? "Yes" : "";
    case "tags":
      return Array.isArray(v)
        ? v
            .map((id) => col.options.find((o) => o.id === id)?.name ?? "")
            .filter(Boolean)
            .join(", ")
        : "";
    default:
      return typeof v === "string" ? v : "";
  }
}

function toIsoDate(s: string): string | undefined {
  const t = s.trim();
  if (DATE_RE.test(t)) return t;
  const ms = Date.parse(t);
  if (Number.isNaN(ms)) return undefined;
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Converts a value from one column definition to another (type change). May add options to `to`. */
export function convertValue(v: CellValue, from: Column, to: Column): CellValue | undefined {
  if (from.type === "tags" && to.type === "tags") return normalizeValue(v, to);
  const text = valueToText(v, from);
  switch (to.type) {
    case "text":
      return text.replace(/\s*\r?\n\s*/g, " ").trim() || undefined;
    case "longtext":
      return text || undefined;
    case "checkbox":
      return from.type === "text" || from.type === "longtext" ? /^\s*(yes|true|x|1|done|✓|✔)\s*$/i.test(text) : !!text;
    case "date":
      return text ? toIsoDate(text) : undefined;
    case "tags": {
      const ids: string[] = [];
      for (const name of text.split(",").map((s) => s.trim())) {
        if (!name) continue;
        let opt = to.options.find((o) => o.name.toLowerCase() === name.toLowerCase());
        if (!opt) {
          opt = { id: newOptionId(to.options), name, color: nextTagColor(to.options) };
          to.options.push(opt);
        }
        if (!ids.includes(opt.id)) ids.push(opt.id);
      }
      return normalizeValue(ids, to);
    }
  }
}

/** Applies an edited column definition (name, type, options), converting the existing values. */
export function updateColumn(t: Table, draft: Column) {
  const i = t.columns.findIndex((c) => c.id === draft.id);
  const old = t.columns[i];
  if (!old) return;
  const next = cleanColumn(draft);
  for (const r of t.rows) {
    const v = r.cells[old.id];
    if (v === undefined) continue;
    setCell(r, next, old.type === next.type && next.type !== "tags" ? v : convertValue(v, old, next));
  }
  t.columns[i] = next;
  cleanView(t);
}

/**
 * How many rows would lose (part of) their value if the column became `draft`: the value read
 * back as text after the change isn't what it was ("maybe" → unticked, "Fri" → no date, two
 * tags → one). Spacing and capitals don't count ("yes" → ticked is fine).
 */
export function lossyRows(t: Table, draft: Column): number {
  const old = findColumn(t, draft.id);
  if (!old) return 0;
  const next: Column = { ...draft, options: draft.options.map((o) => ({ ...o })) };
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  let n = 0;
  for (const r of t.rows) {
    const v = r.cells[old.id];
    if (v === undefined || isEmptyValue(v)) continue;
    const converted = old.type === next.type && next.type !== "tags" ? v : convertValue(v, old, next);
    const kept = converted === undefined ? undefined : normalizeValue(converted, next);
    if (norm(valueToText(kept, next)) !== norm(valueToText(v, old))) n++;
  }
  return n;
}

/** Drops view settings that point at columns, options or operators that no longer exist. */
export function cleanView(t: Table) {
  const v = t.view;
  v.sort = v.sort.filter((s) => findColumn(t, s.col));
  v.filter = v.filter.filter((f) => {
    const col = findColumn(t, f.col);
    if (!col || !OPS_BY_TYPE[col.type].includes(f.op)) return false;
    if (col.type === "tags" && (f.op === "has" || f.op === "not-has")) {
      return f.value === "" || col.options.some((o) => o.id === f.value);
    }
    return true;
  });
  if (!findColumn(t, v.group)) v.group = null;
}

export const OPS_BY_TYPE: Record<ColumnType, FilterOp[]> = {
  text: ["contains", "not-contains", "is", "is-not", "empty", "not-empty"],
  longtext: ["contains", "not-contains", "is", "is-not", "empty", "not-empty"],
  checkbox: ["checked", "unchecked"],
  tags: ["has", "not-has", "empty", "not-empty"],
  date: ["is", "before", "after", "empty", "not-empty"]
};
