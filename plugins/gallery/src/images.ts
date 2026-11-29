// Pure helpers for the gallery (tested). No Obsidian imports.

export const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"]);

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImagePath(path: string): boolean {
  return IMAGE_EXTENSIONS.has(extensionOf(path));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** "img2" before "img10", like Finder/Explorer. */
export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}

/**
 * Is this folder "an image folder", i.e. should clicking it open the gallery?
 * At least 3 images, and images are most of the files directly inside it.
 */
export function looksLikeImageFolder(childNames: string[]): boolean {
  const files = childNames.filter((n) => n.includes("."));
  const images = files.filter(isImagePath).length;
  return images >= 3 && images / files.length >= 0.6;
}

export interface GalleryBlock {
  /** Folder or image paths, as written. */
  sources: string[];
  /** Thumbnail size in px. */
  size: number | null;
  recursive: boolean;
}

/**
 * Parses a ```gallery block: one folder or image per line, plus optional settings:
 *   Art/Concepts
 *   Art/Logo.png
 *   size: 120
 *   subfolders: yes
 */
export function parseGalleryBlock(source: string): GalleryBlock {
  const block: GalleryBlock = { sources: [], size: null, recursive: false };
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("//")) continue;
    const opt = /^(size|subfolders)\s*:\s*(.*)$/i.exec(line);
    if (opt) {
      const [, key, value = ""] = opt;
      if (key!.toLowerCase() === "size") {
        const n = Number.parseInt(value, 10);
        if (Number.isFinite(n) && n >= 40 && n <= 1000) block.size = n;
      } else {
        block.recursive = /^(yes|true|on|1)$/i.test(value.trim());
      }
      continue;
    }
    block.sources.push(cleanLink(line));
  }
  return block;
}

/** Accepts plain paths and wiki-links: `[[Art/Concepts]]`, `![[a.png|alias]]`, leading/trailing slashes. */
export function cleanLink(line: string): string {
  let s = line.trim();
  const wiki = /^!?\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]$/.exec(s);
  if (wiki?.[1]) s = wiki[1];
  return s.replace(/^\/+|\/+$/g, "").trim();
}

/** Candidate vault paths for a source written in a note: as written, then relative to the note's folder. */
export function candidatePaths(source: string, noteFolder: string): string[] {
  const folder = noteFolder === "/" ? "" : noteFolder;
  if (source === "" || source === ".") return [folder];
  return folder ? [source, `${folder}/${source}`] : [source];
}
