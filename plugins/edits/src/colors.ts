// Colour syntax, built on Obsidian's ==highlight==, readable as raw text:
//
//   ==red:words==        red highlight
//   ==red-text:words==   red text, no highlight
//   ==words==            Obsidian's normal highlight (untouched)
//
// Only the names below count (lowercase), and the colon must be followed by a non-space, so
// ordinary highlights like "==note: x==" or "==Red: x==" are left alone.

export const COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "grey"] as const;
export type Color = (typeof COLORS)[number];
export type ColorKind = "highlight" | "text";

export const COLOR_LABELS: Record<Color, string> = {
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  cyan: "Cyan",
  blue: "Blue",
  purple: "Purple",
  pink: "Pink",
  grey: "Grey"
};

const PREFIX = new RegExp(`^(${COLORS.join("|")})(-text)?:(?=\\S)`);

/** The colour prefix at the start of a highlight's content ("red:" / "red-text:"), or null. */
export function parsePrefix(content: string): { color: Color; kind: ColorKind; length: number } | null {
  const m = PREFIX.exec(content);
  if (!m) return null;
  return { color: m[1] as Color, kind: m[2] ? "text" : "highlight", length: m[0].length };
}

export function prefixFor(color: Color, kind: ColorKind): string {
  return kind === "text" ? `${color}-text:` : `${color}:`;
}

/** A ==…== span in a line. Offsets are into the line; `content` excludes the == markers. */
export interface HighlightSpan {
  from: number;
  to: number;
  contentFrom: number;
  contentTo: number;
  prefix: { color: Color; kind: ColorKind; length: number } | null;
}

/** Every ==…== span in a line, skipping `inline code`. */
export function findHighlights(line: string): HighlightSpan[] {
  const spans: HighlightSpan[] = [];
  const code = codeRanges(line);
  const re = /==(?!=)(.+?)==/g;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const from = m.index;
    const to = from + m[0].length;
    if (code.some(([a, b]) => from < b && to > a)) continue;
    spans.push({ from, to, contentFrom: from + 2, contentTo: to - 2, prefix: parsePrefix(m[1]!) });
  }
  return spans;
}

/** [from, to) of `inline code` in a line. */
export function codeRanges(line: string): [number, number][] {
  const out: [number, number][] = [];
  const re = /(`+)[^`]*?\1/g;
  for (let m = re.exec(line); m; m = re.exec(line)) out.push([m.index, m.index + m[0].length]);
  return out;
}
