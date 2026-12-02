// The `.figma` file format: a tiny JSON pointer to a Figma file. Pure (tested).
//   { "name": "Main menu", "url": "https://www.figma.com/design/AbC123/Game-UI?node-id=1-2" }

export interface FigmaLink {
  name: string;
  url: string;
}

export function parseFigmaFile(text: string): FigmaLink {
  if (!text.trim()) return { name: "", url: "" };
  try {
    const data = JSON.parse(text) as Partial<FigmaLink> | null;
    return {
      name: typeof data?.name === "string" ? data.name : "",
      url: typeof data?.url === "string" ? data.url : ""
    };
  } catch {
    // Someone pasted a bare URL into the file: still usable.
    const url = text.trim();
    return { name: "", url: isFigmaUrl(url) ? url : "" };
  }
}

export function serializeFigmaFile(link: FigmaLink): string {
  return JSON.stringify({ name: link.name, url: link.url }, null, 2) + "\n";
}

export function isFigmaUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" && (u.hostname === "figma.com" || u.hostname.endsWith(".figma.com"));
  } catch {
    return false;
  }
}

const KINDS = ["file", "design", "board", "proto", "slides", "deck", "site", "make"];

/** The Figma file key (needed for thumbnails), e.g. "AbC123", or null. */
export function figmaFileKey(url: string): string | null {
  if (!isFigmaUrl(url)) return null;
  const parts = new URL(url.trim()).pathname.split("/").filter(Boolean);
  const i = parts.findIndex((p) => KINDS.includes(p));
  if (i === -1) return null;
  // Branch links look like /design/<key>/branch/<branchKey>/...
  const branch = parts.indexOf("branch", i);
  return (branch !== -1 ? parts[branch + 1] : parts[i + 1]) ?? null;
}

/** The selected frame/node ("1:2") from `?node-id=1-2`, or null. */
export function figmaNodeId(url: string): string | null {
  if (!isFigmaUrl(url)) return null;
  const id = new URL(url.trim()).searchParams.get("node-id");
  return id ? id.replace(/-/g, ":") : null;
}

/** A readable default name from the URL ("Game-UI" → "Game UI"). */
export function nameFromFigmaUrl(url: string): string {
  if (!isFigmaUrl(url)) return "";
  const parts = new URL(url.trim()).pathname.split("/").filter(Boolean);
  const i = parts.findIndex((p) => KINDS.includes(p));
  const slug = i === -1 ? undefined : parts[i + 2];
  if (!slug) return "Figma";
  try {
    return decodeURIComponent(slug).replace(/[-_]+/g, " ").trim() || "Figma";
  } catch {
    return "Figma";
  }
}

/** Removes characters that aren't allowed in file names. */
export function safeFileName(name: string): string {
  return (
    name
      .replace(/[\\/:*?"<>|#^[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Figma"
  );
}

/**
 * Figma's public embed page for a link. No token needed: it shows files shared with
 * "anyone with the link", or asks you to log in to Figma once for private ones.
 */
export function figmaEmbedUrl(url: string): string | null {
  if (!isFigmaUrl(url)) return null;
  return `https://www.figma.com/embed?embed_host=oddsidian&url=${encodeURIComponent(url.trim())}`;
}
