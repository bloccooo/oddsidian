// Small text helpers for the previews (canvas cards, hover, ![[x]]). No Obsidian imports (tested).

/** The first `max` lines of a text, and how many lines it has in all (a final newline isn't a line). */
export function headLines(text: string, max: number): { lines: string[]; total: number } {
  const all = text.replace(/^﻿/, "").split(/\r?\n/);
  if (all.length > 1 && all[all.length - 1] === "") all.pop();
  return { lines: all.slice(0, max), total: all.length };
}

/** Rows in a CSV/TSV text: line breaks inside "quoted values" don't start a row; blank lines don't count. */
export function countTextTableRows(text: string): number {
  let rows = 0;
  let quoted = false;
  let rowHasText = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    if (!quoted && (ch === "\n" || ch === "\r")) {
      if (rowHasText) rows++;
      rowHasText = false;
      continue;
    }
    if (ch !== " " && ch !== "\t" && ch !== "﻿") rowHasText = true;
  }
  return rowHasText ? rows + 1 : rows;
}

/** "1 more row", "120 more rows", "1,204 more lines". */
export function moreLabel(count: number, unit: "row" | "line"): string {
  return `${count.toLocaleString()} more ${unit}${count === 1 ? "" : "s"}`;
}
