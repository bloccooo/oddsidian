// Find and replace in one text column (the column's ⋯ menu): plain text, not patterns, so
// "$", "." or "*" mean themselves.
import { type Table, findColumn, findRow, setCell } from "@oddsidian/shared/table";

export interface Matches {
  /** Times the text is found. */
  count: number;
  /** Rows it's found in. */
  rows: number;
}

function pattern(find: string, matchCase: boolean): RegExp {
  return new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "g" : "gi");
}

const textOf = (table: Table, rowId: string, colId: string) => {
  const v = findRow(table, rowId)?.cells[colId];
  return typeof v === "string" ? v : "";
};

export function countMatches(table: Table, colId: string, rowIds: string[], find: string, matchCase: boolean): Matches {
  if (!find) return { count: 0, rows: 0 };
  const re = pattern(find, matchCase);
  let count = 0;
  let rows = 0;
  for (const id of rowIds) {
    const n = textOf(table, id, colId).match(re)?.length ?? 0;
    count += n;
    if (n) rows++;
  }
  return { count, rows };
}

/** Replaces every match in those rows of the column. Edits `table`; returns what was found. */
export function replaceInColumn(
  table: Table,
  colId: string,
  rowIds: string[],
  find: string,
  replacement: string,
  matchCase: boolean
): Matches {
  const col = findColumn(table, colId);
  const found = countMatches(table, colId, rowIds, find, matchCase);
  if (!col || !found.count) return found;
  const re = pattern(find, matchCase);
  for (const id of rowIds) {
    const row = findRow(table, id);
    const text = textOf(table, id, colId);
    // A function, so "$1" or "$&" typed in the replacement stay as typed.
    if (row && text)
      setCell(
        row,
        col,
        text.replace(re, () => replacement)
      );
  }
  return found;
}
