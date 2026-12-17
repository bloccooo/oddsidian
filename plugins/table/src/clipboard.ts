// Copying and pasting cells as tab-separated text, the way spreadsheets do: copied cells paste
// into Excel, Numbers, Google Sheets or another table, and theirs paste here.
import {
  type Column,
  type Table,
  addRow,
  convertValue,
  findColumn,
  findRow,
  setCell,
  valueToText
} from "@oddsidian/shared/table";
import type { CellRef } from "./navigation";

/** A block of cells: the rows (in the order shown) and the columns it covers. */
export interface CellRange {
  rows: string[];
  cols: string[];
}

/** The cells between two corners, in the order shown. Empty if a corner isn't shown. */
export function rangeBetween(order: string[], columns: Column[], a: CellRef, b: CellRef): CellRange {
  const ids = columns.map((c) => c.id);
  const r1 = order.indexOf(a.row);
  const r2 = order.indexOf(b.row);
  const c1 = ids.indexOf(a.col);
  const c2 = ids.indexOf(b.col);
  if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return { rows: [], cols: [] };
  return {
    rows: order.slice(Math.min(r1, r2), Math.max(r1, r2) + 1),
    cols: ids.slice(Math.min(c1, c2), Math.max(c1, c2) + 1)
  };
}

/** Empties every cell of the range. Returns how many had something in them. */
export function clearCells(table: Table, range: CellRange): number {
  let cleared = 0;
  for (const rowId of range.rows) {
    const row = findRow(table, rowId);
    if (!row) continue;
    for (const colId of range.cols) {
      if (colId in row.cells) cleared++;
      delete row.cells[colId];
    }
  }
  return cleared;
}

/** The cells as text: one line per row, a tab between cells. */
export function copyText(table: Table, range: CellRange): string {
  const grid = range.rows.map((rowId) => {
    const row = findRow(table, rowId);
    return range.cols.map((colId) => {
      const col = findColumn(table, colId);
      return row && col ? valueToText(row.cells[colId], col) : "";
    });
  });
  return toTsv(grid);
}

export function toTsv(grid: string[][]): string {
  const quote = (s: string) => (/[\t\n\r"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return grid.map((cells) => cells.map(quote).join("\t")).join("\n");
}

/** Reads tab-separated text (cells with tabs, line breaks or quotes come "quoted"). */
export function parseTsv(text: string): string[][] {
  const s = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const rows: string[][] = [[]];
  let i = 0;
  for (;;) {
    let cell: string | null = null;
    if (s[i] === '"') {
      let j = i + 1;
      let value = "";
      while (j < s.length) {
        if (s[j] === '"') {
          if (s[j + 1] !== '"') break;
          value += '"';
          j += 2;
        } else value += s[j++];
      }
      // Only a quoted cell if the closing quote ends the cell; else the quote is just text.
      const after = j + 1;
      if (j < s.length && (after >= s.length || s[after] === "\t" || s[after] === "\n")) {
        cell = value;
        i = after;
      }
    }
    if (cell === null) {
      const end = nextBreak(s, i);
      cell = s.slice(i, end);
      i = end;
    }
    rows[rows.length - 1]!.push(cell);
    if (i >= s.length) break;
    if (s[i] === "\n") rows.push([]);
    i++;
  }
  return rows;
}

function nextBreak(s: string, from: number): number {
  for (let k = from; k < s.length; k++) if (s[k] === "\t" || s[k] === "\n") return k;
  return s.length;
}

/** Copied text that is more than one cell (so it fills cells rather than going into one). */
export const isManyCells = (text: string) => /[\t\n]/.test(text.replace(/\r?\n$/, ""));

/** Pasted text reads like a long text cell: links, tags "A, B", "Yes", dates are understood. */
const SOURCE: Column = { id: "", name: "", type: "longtext", options: [], single: false };

export interface PasteResult {
  /** The cells that were filled (rows include new ones). */
  range: CellRange;
  /** Columns that didn't fit on the right and were left out. */
  droppedCols: number;
}

/**
 * Pastes a block of text cells, its top-left corner at `start`. Goes down the rows in the order
 * shown and adds rows at the end when it runs out; never adds columns (what doesn't fit is left
 * out). A single copied cell fills the whole `fill` range, like spreadsheets do. `columns`: the
 * ones shown, left to right (a hidden one is skipped). Edits `table`.
 */
export function pasteCells(
  table: Table,
  order: string[],
  start: CellRef,
  grid: string[][],
  fill?: CellRange,
  columns: Column[] = table.columns
): PasteResult {
  const ids = columns.map((c) => c.id);
  const c0 = ids.indexOf(start.col);
  const r0 = order.indexOf(start.row);
  const none = { range: { rows: [], cols: [] }, droppedCols: 0 };
  if (c0 < 0 || r0 < 0 || !grid.length) return none;

  const single = grid.length === 1 && grid[0]!.length === 1;
  if (single && fill && fill.rows.length * fill.cols.length > 1) {
    const text = grid[0]![0]!;
    grid = fill.rows.map(() => fill.cols.map(() => text));
  }
  const width = Math.max(...grid.map((r) => r.length));
  const cols = ids.slice(c0, c0 + width);
  const rows: string[] = [];
  grid.forEach((cells, i) => {
    const rowId = order[r0 + i] ?? addRow(table, table.rows.length).id;
    rows.push(rowId);
    const row = findRow(table, rowId);
    if (!row) return;
    cols.forEach((colId, j) => {
      const col = findColumn(table, colId);
      if (!col) return;
      const text = cells[j] ?? "";
      setCell(row, col, text ? convertValue(text, SOURCE, col) : undefined);
    });
  });
  return { range: { rows, cols }, droppedCols: Math.max(0, width - cols.length) };
}
