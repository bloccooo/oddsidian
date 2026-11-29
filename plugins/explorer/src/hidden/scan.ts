// Finds dot-files on disk (Obsidian's own index skips them). Desktop only: uses Node's fs.
import type * as FS from "node:fs";
import type * as Path from "node:path";
import type { DiskEntry } from "./plan";

export const MAX_ENTRIES = 5000;

/**
 * @param basePath   vault folder on disk
 * @param folders    vault-relative folders Obsidian already knows (we look for dot-children in each)
 * @param excluded   never-show test
 */
export async function scanHidden(
  fs: typeof FS,
  path: typeof Path,
  basePath: string,
  folders: string[],
  excluded: (p: string) => boolean
): Promise<{ entries: DiskEntry[]; truncated: boolean }> {
  const entries: DiskEntry[] = [];
  let truncated = false;

  const add = async (rel: string, isDir: boolean): Promise<boolean> => {
    if (entries.length >= MAX_ENTRIES) {
      truncated = true;
      return false;
    }
    try {
      const st = await fs.promises.stat(path.join(basePath, rel));
      entries.push({
        path: rel,
        type: isDir ? "folder" : "file",
        mtime: Math.round(st.mtimeMs),
        ctime: Math.round(st.birthtimeMs || st.ctimeMs),
        size: st.size
      });
      return true;
    } catch {
      return false;
    }
  };

  // Everything inside a dot-folder is hidden too.
  const walk = async (rel: string): Promise<void> => {
    let children: FS.Dirent[];
    try {
      children = await fs.promises.readdir(path.join(basePath, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const c of children) {
      const child = `${rel}/${c.name}`;
      if (excluded(child) || c.isSymbolicLink()) continue;
      if (!(await add(child, c.isDirectory()))) {
        if (truncated) return;
        continue;
      }
      if (c.isDirectory()) await walk(child);
    }
  };

  for (const folder of folders) {
    let children: FS.Dirent[];
    try {
      children = await fs.promises.readdir(path.join(basePath, folder), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const c of children) {
      if (!c.name.startsWith(".") || c.isSymbolicLink()) continue;
      const rel = folder ? `${folder}/${c.name}` : c.name;
      if (excluded(rel)) continue;
      if (!(await add(rel, c.isDirectory()))) {
        if (truncated) return { entries, truncated };
        continue;
      }
      if (c.isDirectory()) await walk(rel);
      if (truncated) return { entries, truncated };
    }
  }
  return { entries, truncated };
}
