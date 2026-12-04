// Vault path helpers (forward slashes, relative to the vault root). Pure (tested).

/** "Art/Props/x.png" → "Art/Props"; "" for files at the vault root. */
export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/** Joins and cleans a path ("a/b/../c" → "a/c"); null if it climbs out of the vault. */
export function joinPath(base: string, rel: string): string | null {
  const out: string[] = [];
  for (const part of `${base}/${rel}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}
