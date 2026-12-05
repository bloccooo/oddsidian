// Turns a SheetJS worksheet into a simple grid for display. No Obsidian imports (tested).
import { sheetLib } from "./lib";
import type { CellObject, WorkSheet } from "xlsx";

export interface GridCell {
  text: string;
  numeric: boolean;
  rowSpan: number;
  colSpan: number;
}

export interface Grid {
  /** null = covered by a merged cell (render nothing). */
  rows: (GridCell | null)[][];
  /** Index of the first row/column shown (sheets don't always start at A1). */
  firstRow: number;
  firstCol: number;
  /** Column widths in pixels: wide enough for the text (up to a cap), never narrower than the file's. */
  colWidths: (number | null)[];
  /** True when rows were cut to keep the preview fast. */
  truncated: boolean;
  totalRows: number;
  /** True when columns were cut. */
  colsTruncated: boolean;
  totalCols: number;
}

export const MAX_ROWS = 5000;
export const MAX_COLS = 200;
/** Cells drawn at most: a million table cells would freeze the window. Wide sheets get fewer rows. */
export const MAX_CELLS = 100_000;
/** Text that looks like a number (CSV values are text): right-aligned like real numbers. */
/** Auto column widths: roughly one character per CHAR_PX, kept between these bounds. Text wraps past the max. */
export const MIN_COL_PX = 60;
export const MAX_COL_PX = 360;
const CHAR_PX = 7;
const CELL_PADDING_PX = 16;
const NUMBER_TEXT = /^\s*[-+]?(\d[\d\s,.']*)?\d([.,]\d+)?\s*%?\s*$/;

export function cellText(cell: CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return cell?.w ?? "";
  if (cell.w !== undefined) return cell.w;
  if (cell.v instanceof Date) return cell.v.toLocaleDateString();
  if (typeof cell.v === "boolean") return cell.v ? "TRUE" : "FALSE";
  return String(cell.v);
}

export function sheetToGrid(ws: WorkSheet, maxRows = MAX_ROWS, maxCols = MAX_COLS, maxCells = MAX_CELLS): Grid {
  const ref = ws["!ref"];
  if (!ref) {
    return {
      rows: [],
      firstRow: 0,
      firstCol: 0,
      colWidths: [],
      truncated: false,
      totalRows: 0,
      colsTruncated: false,
      totalCols: 0
    };
  }
  const range = sheetLib().utils.decode_range(ref);
  // Sheets often start at A1 even when the data doesn't; keep A1 so references match Excel.
  const firstRow = 0;
  const firstCol = 0;
  const totalRows = range.e.r - firstRow + 1;
  const totalCols = range.e.c - firstCol + 1;
  const lastCol = Math.min(range.e.c, firstCol + maxCols - 1);
  const rowBudget = Math.max(1, Math.floor(maxCells / (lastCol - firstCol + 1)));
  const lastRow = Math.min(range.e.r, firstRow + Math.min(maxRows, rowBudget) - 1);

  const covered = new Set<string>();
  const spans = new Map<string, { rs: number; cs: number }>();
  for (const m of ws["!merges"] ?? []) {
    spans.set(`${m.s.r}:${m.s.c}`, { rs: m.e.r - m.s.r + 1, cs: m.e.c - m.s.c + 1 });
    for (let r = m.s.r; r <= m.e.r; r++)
      for (let c = m.s.c; c <= m.e.c; c++) if (r !== m.s.r || c !== m.s.c) covered.add(`${r}:${c}`);
  }

  const dense = (ws as { "!data"?: (CellObject | undefined)[][] })["!data"];
  const get = (r: number, c: number): CellObject | undefined =>
    dense ? dense[r]?.[c] : (ws[sheetLib().utils.encode_cell({ r, c })] as CellObject | undefined);

  const rows: (GridCell | null)[][] = [];
  for (let r = firstRow; r <= lastRow; r++) {
    const row: (GridCell | null)[] = [];
    for (let c = firstCol; c <= lastCol; c++) {
      if (covered.has(`${r}:${c}`)) {
        row.push(null);
        continue;
      }
      const cell = get(r, c);
      const span = spans.get(`${r}:${c}`);
      row.push({
        text: cellText(cell),
        numeric: cell?.t === "n" || (cell?.t === "s" && NUMBER_TEXT.test(String(cell.v))),
        rowSpan: span ? Math.min(span.rs, lastRow - r + 1) : 1,
        colSpan: span ? Math.min(span.cs, lastCol - c + 1) : 1
      });
    }
    rows.push(row);
  }

  const colWidths: (number | null)[] = [];
  const cols = ws["!cols"] ?? [];
  for (let c = firstCol; c <= lastCol; c++) {
    const info = cols[c];
    const px = info?.wpx ?? (info?.wch !== undefined ? Math.round(info.wch * 7 + 5) : undefined);
    const fileWidth = px !== undefined && !info?.hidden ? px : null;
    const fit = fitWidth(rows, c - firstCol);
    colWidths.push(fit === null ? fileWidth : Math.max(fileWidth ?? 0, fit));
  }

  return {
    rows,
    firstRow,
    firstCol,
    colWidths,
    truncated: lastRow < range.e.r,
    totalRows,
    colsTruncated: lastCol < range.e.c,
    totalCols
  };
}

/**
 * Width that shows the column's longest line without wrapping, capped so very long text wraps
 * instead of making one huge column. Merged cells are skipped (they span other columns).
 * null for an empty column (keeps the default width).
 */
export function fitWidth(rows: (GridCell | null)[][], col: number): number | null {
  let longest = 0;
  for (const row of rows) {
    const cell = row[col];
    if (!cell || cell.colSpan > 1 || !cell.text) continue;
    for (const line of cell.text.split("\n")) if (line.length > longest) longest = line.length;
    if (longest * CHAR_PX >= MAX_COL_PX) break;
  }
  if (longest === 0) return null;
  return Math.min(MAX_COL_PX, Math.max(MIN_COL_PX, Math.round(longest * CHAR_PX + CELL_PADDING_PX)));
}

/** "Showing the first 500 of 9,000 rows and 200 of 300 columns.", or null when nothing was cut. */
export function truncationNote(grid: Grid): string | null {
  const rows = `${grid.rows.length.toLocaleString()} of ${grid.totalRows.toLocaleString()} rows`;
  const cols = `${(grid.rows[0]?.length ?? 0).toLocaleString()} of ${grid.totalCols.toLocaleString()} columns`;
  if (grid.truncated && grid.colsTruncated) return `Showing the first ${rows} and ${cols}.`;
  if (grid.truncated) return `Showing the first ${rows}.`;
  if (grid.colsTruncated) return `Showing the first ${cols}.`;
  return null;
}

/** Tab-separated text of the whole sheet, for pasting into another spreadsheet or a note. */
export function gridToTsv(grid: Grid): string {
  return grid.rows
    .map((row) =>
      row
        .map((cell) => (cell?.text ?? "").replace(/[\t\r\n]+/g, " "))
        .join("\t")
        .replace(/\t+$/, "")
    )
    .join("\n")
    .replace(/\n+$/, "");
}

/** "A", "B", … "Z", "AA" … */
export function columnName(index: number): string {
  return sheetLib().utils.encode_col(index);
}

/** Rows and columns of a sheet, counted from A1. Uses the real size when only the first rows were read. */
export function sheetSize(ws: WorkSheet): { rows: number; cols: number } {
  const ref = (ws["!fullref"] as string | undefined) ?? ws["!ref"];
  if (!ref) return { rows: 0, cols: 0 };
  const range = sheetLib().utils.decode_range(ref);
  return { rows: range.e.r + 1, cols: range.e.c + 1 };
}
