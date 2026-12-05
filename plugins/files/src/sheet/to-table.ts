// Turns a spreadsheet sheet into an Odd Tables table (.table file). No Obsidian imports (tested).
//
// Cells keep the text the viewer shows ("12.5%", "1,200 €"); formulas, colours and formatting are
// left behind. Column types are guessed from the values: TRUE/FALSE → checkbox, dates → date,
// a few repeated values → tags, text on several lines → long text, anything else → text.
import {
  type Column,
  type Table,
  emptyTable,
  makeColumn,
  newOptionId,
  newRowId,
  nextTagColor,
  setCell
} from "@oddsidian/shared/table";
import type { CellObject, WorkSheet } from "xlsx";
import { cellText, columnName } from "./grid";
import { sheetLib } from "./lib";

/** Past this many rows, ask first: Odd Tables is made for small tables. */
export const BIG_TABLE_ROWS = 1000;

/** Tags guess: at least this many filled cells, at most this many different values… */
const TAGS_MIN_VALUES = 4;
const TAGS_MAX_OPTIONS = 12;
/** …each used at least twice on average, and short (a tag, not a sentence). */
const TAGS_MAX_LENGTH = 40;

const BOOL_TEXT = /^(true|false)$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

interface Cell {
  text: string;
  /** Set for real booleans and TRUE/FALSE text. */
  bool?: boolean;
  /** "YYYY-MM-DD" for date cells without a time of day, and ISO date text. */
  date?: string;
  /** Date cells that also have a time (kept as text: the table's dates have no time). */
  dateTime?: boolean;
}

function readCell(cell: CellObject | undefined): Cell {
  const text = cellText(cell).trim();
  if (!cell || text === "") return { text: "" };
  if (cell.t === "b") return { text, bool: cell.v === true };
  if (cell.t === "d" && cell.v instanceof Date) {
    const ssf = sheetLib().SSF;
    if (ssf.format("hh:mm:ss", cell.v) !== "00:00:00") return { text, dateTime: true };
    return { text, date: ssf.format("yyyy-mm-dd", cell.v) };
  }
  if (BOOL_TEXT.test(text)) return { text, bool: text.toLowerCase() === "true" };
  if (ISO_DATE.test(text)) return { text, date: text };
  return { text };
}

/** Rows and columns of a sheet as cells, without the empty rows and columns. */
function readCells(ws: WorkSheet): Cell[][] {
  const ref = ws["!ref"];
  if (!ref) return [];
  const range = sheetLib().utils.decode_range(ref);
  const dense = (ws as { "!data"?: (CellObject | undefined)[][] })["!data"];
  const get = (r: number, c: number): CellObject | undefined =>
    dense ? dense[r]?.[c] : (ws[sheetLib().utils.encode_cell({ r, c })] as CellObject | undefined);

  const rows: Cell[][] = [];
  for (let r = 0; r <= range.e.r; r++) {
    const row: Cell[] = [];
    for (let c = 0; c <= range.e.c; c++) row.push(readCell(get(r, c)));
    if (row.some((cell) => cell.text !== "")) rows.push(row);
  }
  const used = new Set<number>();
  for (const row of rows) row.forEach((cell, c) => cell.text !== "" && used.add(c));
  return rows.map((row) => row.filter((_, c) => used.has(c)));
}

/** Filled rows of a sheet (headers included), to warn before converting a big one. */
export function sheetRowCount(ws: WorkSheet): number {
  return readCells(ws).length;
}

function guessColumn(t: Table, name: string, values: Cell[]): Column {
  const filled = values.filter((v) => v.text !== "");
  if (filled.length === 0) return makeColumn(t, name, "text");
  if (filled.every((v) => v.bool !== undefined)) return makeColumn(t, name, "checkbox");
  if (filled.every((v) => v.date !== undefined)) return makeColumn(t, name, "date");
  if (filled.some((v) => v.text.includes("\n"))) return makeColumn(t, name, "longtext");

  const distinct = [...new Set(filled.map((v) => v.text))];
  const looksLikeTags =
    filled.length >= TAGS_MIN_VALUES &&
    distinct.length <= Math.min(TAGS_MAX_OPTIONS, filled.length / 2) &&
    distinct.every((v) => v.length <= TAGS_MAX_LENGTH && !/^[-+]?[\d.,\s%€$£]+$/.test(v));
  if (!looksLikeTags) return makeColumn(t, name, "text");

  const col = makeColumn(t, name, "tags");
  col.single = true;
  for (const name of distinct)
    col.options.push({ id: newOptionId(col.options), name, color: nextTagColor(col.options) });
  return col;
}

/**
 * The sheet as a table. With `firstRowIsHeader`, the first filled row names the columns (empty
 * header cells get the column letter); otherwise every row is kept and columns are A, B, C…
 */
export function sheetToTable(ws: WorkSheet, firstRowIsHeader: boolean): Table {
  const t = emptyTable();
  const cells = readCells(ws);
  const header = firstRowIsHeader ? cells[0] : undefined;
  const body = firstRowIsHeader ? cells.slice(1) : cells;
  const width = cells[0]?.length ?? 0;

  for (let c = 0; c < width; c++) {
    const name = header?.[c]?.text.replace(/\s+/g, " ") || columnName(c);
    t.columns.push(
      guessColumn(
        t,
        name,
        body.map((row) => row[c] ?? { text: "" })
      )
    );
  }
  for (const cellsOfRow of body) {
    const row = { id: newRowId(t), cells: {} };
    t.columns.forEach((col, c) => setCell(row, col, tableValue(cellsOfRow[c], col)));
    t.rows.push(row);
  }
  return t;
}

function tableValue(cell: Cell | undefined, col: Column) {
  if (!cell || cell.text === "") return undefined;
  switch (col.type) {
    case "checkbox":
      return cell.bool === true;
    case "date":
      return cell.date;
    case "tags": {
      const option = col.options.find((o) => o.name === cell.text);
      return option ? [option.id] : undefined;
    }
    default:
      return cell.text;
  }
}

/** "Budget.table", or "Budget – Sheet2.table" when the file has several sheets. */
export function tableFileName(baseName: string, sheet: string | null): string {
  if (sheet === null) return baseName;
  const safeSheet = sheet
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return safeSheet ? `${baseName} – ${safeSheet}` : baseName;
}
