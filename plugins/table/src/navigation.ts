// Moving between cells while typing: Enter / Shift+Enter (down / up), Tab / Shift+Tab (right / left).
import type { Column, ColumnType } from "@oddsidian/shared/table";

export type Move = "up" | "down" | "left" | "right";

export interface CellRef {
  row: string;
  col: string;
}

/** Columns Tab moves between while typing (a checkbox has nothing to type). */
const TABBABLE: ColumnType[] = ["text", "longtext", "date", "tags"];

export const cellKey = (rowId: string, colId: string) => `${rowId}:${colId}`;

/** The move an Enter / Tab key press asks for, or null for any other key. */
export function moveOf(e: KeyboardEvent): Move | null {
  if (e.key === "Enter") return e.shiftKey ? "up" : "down";
  if (e.key === "Tab") return e.shiftKey ? "left" : "right";
  return null;
}

/**
 * The cell a move goes to, given the row ids in the order shown. Tab skips checkboxes and wraps
 * to the next / previous row. Worked out before saving the current cell, since saving may move
 * its row (sorted or grouped tables).
 */
export function neighbour(
  order: string[],
  columns: Column[],
  rowId: string,
  colId: string,
  move: Move
): CellRef | null {
  const r = order.indexOf(rowId);
  if (r < 0) return null;
  if (move === "up" || move === "down") {
    const next = order[r + (move === "down" ? 1 : -1)];
    return next ? { row: next, col: colId } : null;
  }
  const cols = columns.filter((c) => TABBABLE.includes(c.type) || c.id === colId);
  const c = cols.findIndex((x) => x.id === colId);
  const dir = move === "right" ? 1 : -1;
  const sameRow = cols[c + dir];
  if (sameRow && sameRow.id !== colId) return { row: rowId, col: sameRow.id };
  const nextRow = order[r + dir];
  const wrapCols = cols.filter((x) => TABBABLE.includes(x.type));
  const wrapCol = dir === 1 ? wrapCols[0] : wrapCols[wrapCols.length - 1];
  return nextRow && wrapCol ? { row: nextRow, col: wrapCol.id } : null;
}
