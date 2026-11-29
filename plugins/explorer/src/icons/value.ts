// Page icons: the `icon:` frontmatter property. Pure (tested).

/** A usable emoji from frontmatter, or null (missing, not an emoji, too long). */
export function normalizeIcon(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v || v.length > 16 || /\s/.test(v)) return null;
  if (!/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v)) return null;
  return v;
}

export function cssString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ")}"`;
}

/** One rule per page with an icon, shown before its name in the file list. */
export function buildIconCss(icons: Map<string, string>): string {
  const rules: string[] = [];
  for (const [path, icon] of icons) {
    rules.push(
      `.nav-file-title[data-path=${cssString(path)}] .nav-file-title-content::before { content: ${cssString(icon)}; }`
    );
  }
  return rules.join("\n");
}

/** Search the emoji list: every word typed must match the start of a word in the name. */
export function matchesQuery(name: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const nameWords = name.toLowerCase().split(/[\s_:,-]+/);
  return words.every((q) => nameWords.some((w) => w.startsWith(q)));
}

/** Most recent first, no duplicates, capped. */
export function pushRecent(recent: string[], emoji: string, max = 24): string[] {
  return [emoji, ...recent.filter((e) => e !== emoji)].slice(0, max);
}
