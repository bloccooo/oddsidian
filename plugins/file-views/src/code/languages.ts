// Which syntax colouring to use for which file. Pure data, no Obsidian imports (tested).

export type LanguageId =
  | "javascript"
  | "typescript"
  | "json"
  | "python"
  | "c"
  | "cpp"
  | "csharp"
  | "java"
  | "kotlin"
  | "shader"
  | "rust"
  | "go"
  | "lua"
  | "ruby"
  | "shell"
  | "powershell"
  | "yaml"
  | "toml"
  | "ini"
  | "xml"
  | "html"
  | "css"
  | "scss"
  | "sql"
  | "diff"
  | "dockerfile"
  | "csv"
  | "tsv";

const BY_EXTENSION: Record<string, LanguageId> = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  json: "json",
  jsonc: "json",
  json5: "json",
  py: "python",
  gd: "python", // GDScript is close enough to Python for colouring
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  cs: "csharp",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  shader: "shader",
  hlsl: "shader",
  glsl: "shader",
  cginc: "shader",
  compute: "shader",
  gdshader: "shader",
  vert: "shader",
  frag: "shader",
  wgsl: "shader",
  rs: "rust",
  go: "go",
  lua: "lua",
  rb: "ruby",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  ps1: "powershell",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  ini: "ini",
  cfg: "ini",
  conf: "ini",
  properties: "ini",
  env: "ini",
  tscn: "ini", // Godot text scenes/resources
  tres: "ini",
  godot: "ini",
  gitignore: "ini",
  gitattributes: "ini",
  editorconfig: "ini",
  xml: "xml",
  svg: "xml",
  uxml: "xml",
  csproj: "xml",
  html: "html",
  htm: "html",
  css: "css",
  uss: "css",
  scss: "scss",
  sql: "sql",
  diff: "diff",
  patch: "diff",
  dockerfile: "dockerfile",
  csv: "csv",
  tsv: "tsv"
};

/** Language for a file extension (case-insensitive), or null for plain text. */
export function languageForExtension(extension: string): LanguageId | null {
  return BY_EXTENSION[extension.toLowerCase()] ?? null;
}

const BY_NAME: Record<string, LanguageId> = {
  dockerfile: "dockerfile",
  makefile: "shell",
  ".gitignore": "ini",
  ".gitattributes": "ini",
  ".gitmodules": "ini",
  ".editorconfig": "ini",
  ".env": "ini",
  ".npmrc": "ini",
  ".prettierrc": "json",
  ".eslintrc": "json"
};

/** Language for a file: by extension, or by name for dot-files and files without one. */
export function languageForFile(name: string, extension: string): LanguageId | null {
  const byName = BY_NAME[name.toLowerCase()];
  if (byName) return byName;
  if (extension) return languageForExtension(extension);
  if (name.startsWith(".")) return languageForExtension(name.slice(1).split(".").pop() ?? "");
  return null;
}

/** Default extensions opened with the code view (editable in settings). */
export const DEFAULT_CODE_EXTENSIONS = [
  "txt",
  "log",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "json",
  "jsonc",
  "py",
  "gd",
  "cs",
  "c",
  "h",
  "cpp",
  "hpp",
  "java",
  "kt",
  "shader",
  "hlsl",
  "glsl",
  "cginc",
  "compute",
  "gdshader",
  "rs",
  "go",
  "lua",
  "rb",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "bat",
  "yaml",
  "yml",
  "toml",
  "ini",
  "cfg",
  "env",
  "tscn",
  "tres",
  "godot",
  "xml",
  "uxml",
  "css",
  "uss",
  "scss",
  "sql",
  "diff",
  "patch",
  "gitignore",
  "gitattributes",
  "editorconfig"
];

/** Extensions Obsidian (or another view of ours) already owns: never claim them. */
export const RESERVED_EXTENSIONS = new Set([
  "md",
  "canvas",
  "base",
  "pdf",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "bmp",
  "svg",
  "webp",
  "avif",
  "mp3",
  "wav",
  "m4a",
  "ogg",
  "flac",
  "3gp",
  "mp4",
  "webm",
  "ogv",
  "mov",
  "mkv",
  "html",
  "htm",
  "figma",
  "glb",
  "gltf",
  "fbx",
  "obj",
  "stl",
  "dae",
  "xlsx",
  "xls",
  "xlsm",
  "ods",
  "csv",
  "tsv"
]);

/** Parses the settings text ("ts, js py") into a clean, de-duplicated extension list. */
export function parseExtensionList(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const ext = raw.trim().replace(/^\.+/, "").toLowerCase();
    if (ext && !RESERVED_EXTENSIONS.has(ext) && !out.includes(ext)) out.push(ext);
  }
  return out;
}
