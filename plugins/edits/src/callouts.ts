// Callout colour and icon, stored in Obsidian's callout metadata so the raw text stays plain:
//
//   > [!note|red rocket] Launch plan
//
// Obsidian puts "red rocket" in the callout's data-callout-metadata attribute; styles.css colours
// it, callout-ui.ts swaps the icon. Unknown words in the metadata are kept as they are.
import { COLORS, type Color } from "./colors";

/** Icons offered in the callout picker (Lucide names, as Obsidian ships them). */
export const CALLOUT_ICONS = [
  "pencil",
  "info",
  "lightbulb",
  "flame",
  "check-circle",
  "help-circle",
  "alert-triangle",
  "zap",
  "bug",
  "star",
  "heart",
  "bookmark",
  "flag",
  "target",
  "rocket",
  "calendar",
  "clock",
  "user",
  "users",
  "message-circle",
  "megaphone",
  "lock",
  "link",
  "image",
  "palette",
  "gamepad-2",
  "code",
  "wrench",
  "box",
  "map",
  "trophy",
  "sparkles"
] as const;

const ICON_SET = new Set<string>(CALLOUT_ICONS);
const COLOR_SET = new Set<string>(COLORS);

const HEAD = /^(\s*(?:>\s*)+)\[!([^\]|]*)(?:\|([^\]]*))?\]/;

export interface CalloutStyle {
  color: Color | null;
  icon: string | null;
}

/** The colour and icon in a callout's metadata ("red rocket"). */
export function parseCalloutMeta(meta: string | null | undefined): CalloutStyle {
  let color: Color | null = null;
  let icon: string | null = null;
  for (const word of (meta ?? "").split(/\s+/)) {
    if (!color && COLOR_SET.has(word)) color = word as Color;
    else if (!icon && ICON_SET.has(word)) icon = word;
  }
  return { color, icon };
}

export function isCalloutHeader(line: string): boolean {
  return HEAD.test(line);
}

/** The header line with a new colour and/or icon (undefined = keep, null = remove). */
export function setCalloutStyle(line: string, change: { color?: Color | null; icon?: string | null }): string {
  const m = HEAD.exec(line);
  if (!m) return line;
  const old = parseCalloutMeta(m[3]);
  const color = change.color === undefined ? old.color : change.color;
  const icon = change.icon === undefined ? old.icon : change.icon;
  const others = (m[3] ?? "").split(/\s+/).filter((w) => w && !COLOR_SET.has(w) && !ICON_SET.has(w));
  const meta = [color, icon, ...others].filter(Boolean).join(" ");
  return `${m[1]}[!${m[2]}${meta ? "|" + meta : ""}]` + line.slice(m[0].length);
}
