// Keeping links in tables right when files are renamed. Obsidian only rewrites links in notes and
// canvases, never in other file types, so the plugin does it for .table files. Pure, unit-tested.
import type { Table } from "@oddsidian/shared/table";

const WIKILINK = /\[\[([^\]|#^\n]*)([#^][^\]|\n]*)?(\|[^\]\n]*)?\]\]/g;
const MD_LINK = /(\[[^\]\n]*\]\()([^)\s]+)(\))/g;

/**
 * Rewrites the link paths in a text. `fn` gets each link's path (without #heading or |alias)
 * and returns the new path, or null to leave it alone.
 */
export function rewriteLinks(text: string, fn: (linkpath: string) => string | null): string {
  let out = text.replace(WIKILINK, (all, path: string, sub = "", alias = "") => {
    const next = path.trim() ? fn(path.trim()) : null;
    return next === null ? all : `[[${next}${sub}${alias}]]`;
  });
  out = out.replace(MD_LINK, (all, open: string, href: string, close: string) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return all; // URLs, obsidian://…
    const hash = href.indexOf("#");
    const rawPath = hash >= 0 ? href.slice(0, hash) : href;
    const rest = hash >= 0 ? href.slice(hash) : "";
    let path: string;
    try {
      path = decodeURI(rawPath);
    } catch {
      path = rawPath;
    }
    const next = path ? fn(path) : null;
    return next === null ? all : `${open}${encodeURI(next)}${rest}${close}`;
  });
  return out;
}

/**
 * Could a link path have pointed at `oldPath`? Obsidian links are case-insensitive, may leave
 * out ".md", and may give only the end of the path ("Note" or "Folder/Note" for "A/Folder/Note.md").
 */
export function linkPointsTo(linkpath: string, oldPath: string): boolean {
  const lp = linkpath.toLowerCase().replace(/^\/+/, "");
  const old = oldPath.toLowerCase();
  const oldNoMd = old.replace(/\.md$/, "");
  return lp === old || lp === oldNoMd || old.endsWith("/" + lp) || oldNoMd.endsWith("/" + lp);
}

/** Rewrites links in every text cell. Returns true if anything changed. */
export function rewriteTableLinks(t: Table, fn: (linkpath: string) => string | null): boolean {
  let changed = false;
  const textCols = t.columns.filter((c) => c.type === "text" || c.type === "longtext");
  for (const row of t.rows) {
    for (const col of textCols) {
      const v = row.cells[col.id];
      if (typeof v !== "string" || !v.includes("[")) continue;
      const next = rewriteLinks(v, fn);
      if (next !== v) {
        row.cells[col.id] = next;
        changed = true;
      }
    }
  }
  return changed;
}
