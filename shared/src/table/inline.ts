// The little bit of markdown allowed in text cells: **bold**, *italic*, [[links]], [text](url)
// and bare URLs. Pure (no DOM), unit-tested; the view turns the nodes into elements.

export type Inline =
  | { k: "text"; s: string }
  | { k: "bold"; c: Inline[] }
  | { k: "italic"; c: Inline[] }
  | { k: "wikilink"; target: string; label: string }
  | { k: "link"; href: string; label: string }
  | { k: "break" };

const MD_LINK = /^\[([^\]\n]*)\]\(([^)\s]+)\)/;
const URL_RE = /^https?:\/\/[^\s<>]*[^\s<>.,;:!?)\]'"*_]/;
const ESCAPABLE = "\\*_[]()#|`~";

/** How Obsidian shows a link without an alias: "Note#Heading" → "Note > Heading". */
export function wikilinkLabel(target: string): string {
  return target.replace(/#\^?/g, " > ").trim();
}

/** Index of the closing `marker` for an opening one at `from`, or -1. */
function findClose(s: string, from: number, marker: string): number {
  let j = s.indexOf(marker, from);
  while (j >= 0) {
    // "***x***": the closing "**" is the last two stars of the run.
    while (marker.length === 2 && s[j + 2] === marker[0]) j++;
    const inner = s.slice(from, j);
    if (inner && !/^\s/.test(inner) && !/\s$/.test(inner)) return j;
    j = s.indexOf(marker, j + 1);
  }
  return -1;
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push({ k: "text", s: buf });
    buf = "";
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    const rest = s.slice(i);

    if (ch === "\\" && i + 1 < s.length && ESCAPABLE.includes(s[i + 1]!)) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === "\n") {
      flush();
      out.push({ k: "break" });
      i++;
      continue;
    }
    if (rest.startsWith("[[")) {
      const j = s.indexOf("]]", i + 2);
      const body = j > 0 ? s.slice(i + 2, j) : "";
      if (body && !body.includes("\n")) {
        const bar = body.indexOf("|");
        const target = (bar >= 0 ? body.slice(0, bar) : body).trim();
        const alias = bar >= 0 ? body.slice(bar + 1).trim() : "";
        flush();
        out.push({ k: "wikilink", target, label: alias || wikilinkLabel(target) });
        i = j + 2;
        continue;
      }
    }
    if (ch === "[") {
      const m = MD_LINK.exec(rest);
      if (m) {
        flush();
        out.push({ k: "link", href: m[2]!, label: m[1] || m[2]! });
        i += m[0].length;
        continue;
      }
    }
    if ((ch === "h" || ch === "H") && !isWordChar(s[i - 1])) {
      const m = URL_RE.exec(rest);
      if (m) {
        flush();
        out.push({ k: "link", href: m[0], label: m[0] });
        i += m[0].length;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      // "_" only counts at word edges (snake_case stays text), like in Obsidian.
      const canOpen = ch === "*" || !isWordChar(s[i - 1]);
      const double = s[i + 1] === ch;
      if (canOpen && double) {
        const j = findClose(s, i + 2, ch + ch);
        if (j > 0 && (ch === "*" || !isWordChar(s[j + 2]))) {
          flush();
          out.push({ k: "bold", c: parseInline(s.slice(i + 2, j)) });
          i = j + 2;
          continue;
        }
      }
      if (canOpen) {
        const j = findClose(s, i + 1, ch);
        if (j > 0 && (ch === "*" || !isWordChar(s[j + 1]))) {
          flush();
          out.push({ k: "italic", c: parseInline(s.slice(i + 1, j)) });
          i = j + 1;
          continue;
        }
      }
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

/** The text a reader sees (no markup), for sorting, filtering and grouping. */
export function inlineToPlain(nodes: Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.k) {
        case "text":
          return n.s;
        case "bold":
        case "italic":
          return inlineToPlain(n.c);
        case "wikilink":
        case "link":
          return n.label;
        case "break":
          return "\n";
      }
    })
    .join("");
}

export const plainText = (s: string) => inlineToPlain(parseInline(s));
