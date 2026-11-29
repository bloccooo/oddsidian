// Finding picture links in a line of markdown and writing a width into them. Pure (tested).
//
//   ![[a.png]]           → ![[a.png|400]]
//   ![[a.png|alt|200]]   → ![[a.png|alt|400]]
//   ![](a.png)           → ![400](a.png)
//   ![Logo|200x80](a.png) → ![Logo|400](a.png)

export interface ImageLink {
  /** Offsets in the text: `text.slice(from, to)` is the whole link, `!` included. */
  from: number;
  to: number;
  text: string;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const SIZE = /^\d+(x\d+)?$/;

/**
 * Picture links in `text`, in order. Wiki embeds count only when they point at an image file;
 * markdown `![…](…)` links always do (they can only show pictures). Inline `code` is skipped.
 */
export function findImageLinks(text: string): ImageLink[] {
  const out: ImageLink[] = [];
  const re = /`+[^`]*`+|!\[\[([^\]\n]+)\]\]|!\[([^\]\n]*)\]\(([^)\n]+)\)/g;
  for (const m of text.matchAll(re)) {
    if (m[0].startsWith("`")) continue;
    if (m[1] !== undefined) {
      const target = m[1].split("|")[0]!.split("#")[0]!.trim();
      if (!IMAGE_EXT.test(target)) continue;
    }
    out.push({ from: m.index, to: m.index + m[0].length, text: m[0] });
  }
  return out;
}

/** The link with its width set to `width` px (height dropped so the picture keeps its shape). */
export function withWidth(link: string, width: number): string {
  const w = String(Math.round(width));
  const wiki = /^!\[\[([^\]]+)\]\]$/.exec(link);
  if (wiki) {
    const parts = wiki[1]!.split("|");
    if (parts.length > 1 && SIZE.test(parts[parts.length - 1]!.trim())) parts[parts.length - 1] = w;
    else parts.push(w);
    return `![[${parts.join("|")}]]`;
  }
  const md = /^!\[([^\]]*)\]\((.*)\)$/.exec(link);
  if (!md) return link;
  const alt = md[1]!;
  let next: string;
  if (alt.trim() === "" || SIZE.test(alt.trim())) next = w;
  else if (/\|\s*\d+(x\d+)?\s*$/.test(alt)) next = alt.replace(/\|\s*\d+(x\d+)?\s*$/, `|${w}`);
  else next = `${alt}|${w}`;
  return `![${next}](${md[2]})`;
}

/** The link whose text covers `offset` (or starts right there), else the nearest one. */
export function linkAt(links: ImageLink[], offset: number): ImageLink | null {
  const inside = links.find((l) => offset >= l.from && offset < l.to);
  if (inside) return inside;
  let best: ImageLink | null = null;
  for (const l of links) if (!best || Math.abs(l.from - offset) < Math.abs(best.from - offset)) best = l;
  return best;
}
