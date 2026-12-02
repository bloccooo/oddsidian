// Pure helpers for the HTML runner (tested).

/** Turns Obsidian's resource URL for a folder into a usable <base href> (no cache query, trailing slash). */
export function folderBaseUrl(resourceUrl: string): string {
  const clean = resourceUrl.replace(/[?#].*$/, "");
  return clean.endsWith("/") ? clean : `${clean}/`;
}

/**
 * Adds `<base href>` so relative paths (images, scripts next to the HTML file) resolve
 * against the file's folder. Leaves pages that already declare a <base> alone.
 */
export function withBaseHref(html: string, baseUrl: string): string {
  if (/<base[\s>]/i.test(html)) return html;
  const tag = `<base href="${baseUrl.replace(/"/g, "&quot;")}">`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return html.slice(0, at) + tag + html.slice(at);
  }
  return tag + html;
}

/**
 * What the sketch may do inside its frame. Deliberately NOT `allow-same-origin`: the page
 * runs as an anonymous origin, so it can't reach Obsidian, the vault or Node.
 */
export const IFRAME_SANDBOX = [
  "allow-scripts",
  "allow-forms",
  "allow-modals",
  "allow-popups",
  "allow-pointer-lock",
  "allow-downloads"
].join(" ");
