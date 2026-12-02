// A small, read-only cut of a table as plain text: what previews (canvas cards, hover, ![[x]])
// show. Odd Files builds the same shape from spreadsheets, so all table previews look alike. Pure.
import { type Table, parseTable, valueToText } from "./format";
import { plainText } from "./inline";

export interface CellPreview {
  /** Column names, when the file has real ones (.table). Spreadsheets have none. */
  header: string[] | null;
  /** The first rows, as plain text (one line per cell). */
  rows: string[][];
  /** Rows in the whole table, including the ones not in `rows`. */
  totalRows: number;
  /** Columns in the whole table, including the ones cut off. */
  totalColumns: number;
}

/** One line of plain text: markup removed, line breaks become spaces. */
function oneLine(s: string): string {
  return s.replace(/\s*\n\s*/g, " ").trim();
}

/** The first rows of a parsed table, in file order, as plain text. */
export function previewTable(t: Table, maxRows: number, maxColumns: number): CellPreview {
  const columns = t.columns.slice(0, maxColumns);
  return {
    header: columns.map((c) => c.name),
    rows: t.rows.slice(0, maxRows).map((r) =>
      columns.map((c) => {
        if (c.type === "checkbox") return r.cells[c.id] === true ? "✓" : "";
        const text = valueToText(r.cells[c.id], c);
        return oneLine(c.type === "text" || c.type === "longtext" ? plainText(text) : text);
      })
    ),
    totalRows: t.rows.length,
    totalColumns: t.columns.length
  };
}

/** The first rows of a .table file's text. Throws TableFormatError if the file is damaged. */
export function previewTableFile(text: string, maxRows: number, maxColumns: number): CellPreview {
  return previewTable(parseTable(text), maxRows, maxColumns);
}
