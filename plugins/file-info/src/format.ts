// Pure formatting helpers (tested).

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

export type FileKind = "note" | "canvas" | "image" | "video" | "audio" | "pdf" | "spreadsheet" | "other";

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

export function fileKind(extension: string): FileKind {
  return KINDS[extension.toLowerCase()] ?? "other";
}

/** Notes, canvases and bases are "documents": opening them doesn't pop the info tab up. */
export function isDocument(extension: string): boolean {
  const k = fileKind(extension);
  return k === "note" || k === "canvas";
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
