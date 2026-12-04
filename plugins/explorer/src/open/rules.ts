// What a click in the file list does with a file. Pure (tested).

import { CODE_VIEW_TYPE, FIGMA_VIEW_TYPE, HTML_VIEW_TYPE } from "@oddsidian/shared";

/** View types where "open in the default app" makes no sense: Obsidian is the editor. */
const IN_OBSIDIAN_VIEWS = new Set(["markdown", "canvas", "bases", CODE_VIEW_TYPE, HTML_VIEW_TYPE, FIGMA_VIEW_TYPE]);
const IN_OBSIDIAN_EXTENSIONS = new Set(["md", "canvas", "base", "csv", "tsv", "figma"]);

/**
 * Double-click → default app? Yes for pictures, videos, PDFs, spreadsheets, unknown files;
 * no for notes, canvases, code and text files.
 */
export function doubleClickOpensDefaultApp(extension: string, viewType: string | null): boolean {
  if (IN_OBSIDIAN_EXTENSIONS.has(extension.toLowerCase())) return false;
  return !(viewType && IN_OBSIDIAN_VIEWS.has(viewType));
}

/** Plain text, judging from the first bytes: no NUL bytes and not mostly control characters. */
export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  let control = 0;
  for (const b of bytes) {
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) control++;
  }
  return control / bytes.length < 0.05;
}

export const TEXT_SNIFF_MAX_SIZE = 5 * 1024 * 1024;
