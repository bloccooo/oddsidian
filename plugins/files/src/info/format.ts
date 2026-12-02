// Pure formatting helpers (tested).
import { MODEL_EXTENSIONS } from "../model/formats";

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "–";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")} ${units[i]}`;
}

/** 75.4 → "1:15", 3725 → "1:02:05". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "–";
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export type FileKind = "note" | "canvas" | "image" | "video" | "audio" | "model" | "pdf" | "spreadsheet" | "other";

const KINDS: Record<string, FileKind> = {
  md: "note",
  canvas: "canvas",
  base: "canvas",
  pdf: "pdf",
  xlsx: "spreadsheet",
  xls: "spreadsheet",
  xlsm: "spreadsheet",
  ods: "spreadsheet",
  csv: "spreadsheet"
};
for (const e of ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"]) KINDS[e] = "image";
for (const e of ["mp4", "webm", "mov", "ogv", "mkv", "m4v"]) KINDS[e] = "video";
for (const e of ["mp3", "wav", "m4a", "ogg", "flac", "aac", "3gp"]) KINDS[e] = "audio";
for (const e of MODEL_EXTENSIONS) KINDS[e] = "model";

export function fileKind(extension: string): FileKind {
  return KINDS[extension.toLowerCase()] ?? "other";
}

/**
 * "Asset" files: pictures (SVG included), video, audio and 3D models. Their size and measures are
 * shown in the status bar. Not notes, canvases, tables, code, spreadsheets, PDFs…
 */
export function isAsset(extension: string): boolean {
  const k = fileKind(extension);
  return k === "image" || k === "video" || k === "audio" || k === "model";
}

/** What's known about an asset so far; missing fields are left out of the text. */
export interface AssetMeasures {
  width?: number;
  height?: number;
  /** Seconds. */
  duration?: number;
}

/** Status bar text: "1920 × 1080 px · 1:15 · 24 MB"; just "3.1 MB" for a 3D model. */
export function assetSummary(m: AssetMeasures, bytes: number): string {
  const parts: string[] = [];
  if (m.width && m.height) parts.push(`${m.width} × ${m.height} px`);
  if (m.duration !== undefined && Number.isFinite(m.duration)) parts.push(formatDuration(m.duration));
  parts.push(formatBytes(bytes));
  return parts.join(" · ");
}

export function kindLabel(kind: FileKind, extension: string): string {
  const ext = extension ? extension.toUpperCase() : "File";
  switch (kind) {
    case "note":
      return "Note (Markdown)";
    case "canvas":
      return extension === "base" ? "Base" : "Canvas";
    case "image":
      return `${ext} image`;
    case "video":
      return `${ext} video`;
    case "audio":
      return `${ext} audio`;
    case "model":
      return `${ext} 3D model`;
    case "pdf":
      return "PDF document";
    case "spreadsheet":
      return `${ext} spreadsheet`;
    default:
      return extension ? `${ext} file` : "File";
  }
}

export function countWords(text: string): number {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
  return body.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu)?.length ?? 0;
}
