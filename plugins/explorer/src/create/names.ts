// Pure naming helpers for the "New…" menu (tested).

/** " .PY " → "py". Null when it isn't a usable extension (letters, digits, - and _ only). */
export function normalizeExtension(input: string): string | null {
  const ext = input.trim().replace(/^\.+/, "").toLowerCase();
  return /^[a-z0-9_-]{1,16}$/.test(ext) ? ext : null;
}

/** Removes characters that aren't allowed in file names; empty → "Untitled". */
export function safeBaseName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|#^[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^\.+/, "") || "Untitled"
  );
}

/** "Untitled.canvas" taken → "Untitled 2.canvas"… */
export function uniqueFilePath(folder: string, base: string, ext: string, taken: (path: string) => boolean): string {
  const prefix = folder && folder !== "/" ? `${folder}/` : "";
  const path = (suffix: string) => `${prefix}${base}${suffix}.${ext}`;
  if (!taken(path(""))) return path("");
  for (let i = 2; ; i++) if (!taken(path(` ${i}`))) return path(` ${i}`);
}
