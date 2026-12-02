// Opening spreadsheet files with SheetJS. No Obsidian imports (tested).
import xlsx from "lazy:xlsx";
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
  return xlsx().read(clean, { type: "string", raw: true, dense: true, ...(tsv ? { FS: "\t" } : {}) });
}

export function readBinaryTable(data: ArrayBuffer): WorkBook {
  return xlsx().read(data, { type: "array", dense: true, cellDates: true });
}
