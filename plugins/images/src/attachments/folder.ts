// Where an added file (picture, PDF…) goes: the closest attachment folder above the note.
// Pure path logic, no Obsidian: tested in test/attachments.test.ts.

/**
 * The attachment folder name to look for, from Obsidian's "Default location for new
 * attachments" setting (`attachmentFolderPath`). Only a single folder name at the vault root
 * ("Media") turns the rule on; anything else ("./", "./assets", "Files/Media", vault root) keeps
 * Obsidian's own behaviour.
 */
export function mediaFolderName(setting: unknown): string | null {
  if (typeof setting !== "string") return null;
  const name = setting.trim().replace(/^\/+|\/+$/g, "");
  if (!name || name === "." || name.startsWith("./") || name.includes("/")) return null;
  return name;
}

/**
 * The closest `<name>` folder in the note's folder or any folder above it, not counting the
 * vault root. Null: none found, so the one at the root is used (Obsidian creates it if needed).
 */
export function nearestMediaFolder(notePath: string, name: string, isFolder: (path: string) => boolean): string | null {
  const parts = notePath.split("/").slice(0, -1);
  for (let depth = parts.length; depth > 0; depth--) {
    const candidate = `${parts.slice(0, depth).join("/")}/${name}`;
    if (isFolder(candidate)) return candidate;
  }
  return null;
}

/** "photo.png" → ["photo", "png"]; "README" → ["README", ""]. */
export function splitName(filename: string): [string, string] {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? [filename.slice(0, dot), filename.slice(dot + 1)] : [filename, ""];
}

/** First free path in `folder`: "photo.png", then "photo 1.png", "photo 2.png"… (like Obsidian). */
export function availablePath(folder: string, filename: string, taken: (path: string) => boolean): string {
  const [base, ext] = splitName(filename);
  const suffix = ext ? `.${ext}` : "";
  for (let n = 0; ; n++) {
    const path = `${folder}/${base}${n === 0 ? "" : ` ${n}`}${suffix}`;
    if (!taken(path)) return path;
  }
}
