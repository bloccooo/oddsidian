// Opening spreadsheet files with SheetJS. No Obsidian imports (tested).
import { sheetLib } from "./lib";
import type { WorkBook } from "xlsx";

export const TEXT_TABLE_EXTENSIONS = ["csv", "tsv"];
export const BINARY_EXTENSIONS = ["xlsx", "xlsm", "xls", "ods"];

export function isTextTable(extension: string): boolean {
  return TEXT_TABLE_EXTENSIONS.includes(extension.toLowerCase());
}

/** CSV/TSV text: values are kept exactly as written ("007" stays "007"); `,` or `;` detected. */
export function readTextTable(text: string, extension: string): WorkBook {
  const clean = text.replace(/^﻿/, "");
  const tsv = extension.toLowerCase() === "tsv";
  return sheetLib().read(clean, { type: "string", raw: true, dense: true, ...(tsv ? { FS: "\t" } : {}) });
}

export function readBinaryTable(data: ArrayBuffer): WorkBook {
  return sheetLib().read(data, { type: "array", dense: true, cellDates: true });
}

/**
 * Only the first `rows` rows of the first sheet, for previews: SheetJS skips the rest, so big
 * files stay fast. `!fullref` on the sheet keeps the real size (binary files only).
 */
export function readSheetHead(data: string | ArrayBuffer, extension: string, rows: number): WorkBook {
  if (typeof data === "string") {
    const tsv = extension.toLowerCase() === "tsv";
    return sheetLib().read(data.replace(/^﻿/, ""), {
      type: "string",
      raw: true,
      dense: true,
      sheetRows: rows,
      ...(tsv ? { FS: "\t" } : {})
    });
  }
  return sheetLib().read(data, { type: "array", dense: true, cellDates: true, sheetRows: rows, sheets: 0 });
}
