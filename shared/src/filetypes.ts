// File kinds by extension, for the share site (how to show a file), and the view types of
// Odd Files that other plugins open. Pure.

/** Odd Files' views other plugins switch to or check for ("Open as text", double-click rules). */
export const CODE_VIEW_TYPE = "odd-code";
export const HTML_VIEW_TYPE = "odd-html";
export const FIGMA_VIEW_TYPE = "odd-figma";

export type FileKind = "markdown" | "canvas" | "image" | "pdf" | "video" | "audio" | "text" | "other";

const KINDS: Record<string, FileKind> = {
  md: "markdown",
  canvas: "canvas",
  pdf: "pdf"
};
for (const e of ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg", "ico"]) KINDS[e] = "image";
for (const e of ["mp4", "webm", "mov", "m4v", "ogv"]) KINDS[e] = "video";
for (const e of ["mp3", "wav", "ogg", "m4a", "flac", "aac", "opus"]) KINDS[e] = "audio";
for (const e of [
  "txt",
  "json",
  "csv",
  "tsv",
  "yaml",
  "yml",
  "toml",
  "ini",
  "xml",
  "html",
  "htm",
  "css",
  "js",
  "mjs",
  "ts",
  "tsx",
  "jsx",
  "py",
  "gd",
  "cs",
  "shader",
  "hlsl",
  "glsl",
  "c",
  "h",
  "cpp",
  "hpp",
  "rs",
  "go",
  "java",
  "kt",
  "lua",
  "sh",
  "bat",
  "ps1",
  "sql",
  "log",
  "table",
  "figma"
]) {
  KINDS[e] = "text";
}

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function fileKind(path: string): FileKind {
  return KINDS[extensionOf(path)] ?? "other";
}

const TYPES: Record<string, string> = {
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  json: "application/json; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  opus: "audio/opus",
  zip: "application/zip"
};

/** Content-Type for serving a file as-is; text kinds default to plain text. */
export function contentType(path: string): string {
  const ext = extensionOf(path);
  return TYPES[ext] ?? (fileKind(path) === "text" ? "text/plain; charset=utf-8" : "application/octet-stream");
}
