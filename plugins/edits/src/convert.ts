// "Turn into": changes the blocks touched by the selection into another type. Pure.
//
// The rule:
//  1. Take the lines the selection touches. If they're inside a quote, callout or code block,
//     take that whole block (it's one thing to the reader).
//  2. Strip what made them what they were: heading #, list/checkbox markers, quote >, the
//     callout's [!type] line (its title, if any, is kept as a line), code fences.
//  3. Apply the new type: headings and lists per line (one line = one paragraph in Obsidian),
//     quote/callout/code around all the lines together. Blank lines stay.
import { type TextEdit, lineRanges } from "./format";

export type BlockType = "text" | "h1" | "h2" | "h3" | "bullet" | "numbered" | "todo" | "quote" | "callout" | "code";

export const BLOCK_TYPES: { type: BlockType; title: string; icon: string }[] = [
  { type: "text", title: "Normal text", icon: "pilcrow" },
  { type: "h1", title: "Heading 1", icon: "heading-1" },
  { type: "h2", title: "Heading 2", icon: "heading-2" },
  { type: "h3", title: "Heading 3", icon: "heading-3" },
  { type: "bullet", title: "Bulleted list", icon: "list" },
  { type: "numbered", title: "Numbered list", icon: "list-ordered" },
  { type: "todo", title: "Checkbox", icon: "check-square" },
  { type: "quote", title: "Quote", icon: "quote" },
  { type: "callout", title: "Callout", icon: "message-square-warning" },
  { type: "code", title: "Code block", icon: "code" }
];

const FENCE = /^\s*(```|~~~)/;
const QUOTE = /^\s*(?:>\s?)+/;
const CALLOUT_HEAD = /^\[![^\]]*\][+-]?\s*(.*)$/;
const LINE_MARKER = /^(\s*)(#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)?/;

interface Item {
  indent: string;
  text: string;
  /** Source line index, and how many characters before the text were stripped from it. */
  source: number;
  stripped: number;
}

/** Fenced code blocks as [first line index, last line index]. */
function fences(lines: string[]): [number, number][] {
  const out: [number, number][] = [];
  let open = -1;
  lines.forEach((l, i) => {
    if (!FENCE.test(l)) return;
    if (open === -1) open = i;
    else {
      out.push([open, i]);
      open = -1;
    }
  });
  return out;
}

/** The line range [a, b] (indexes) that the conversion works on. */
function expand(lines: string[], a: number, b: number): [number, number] {
  for (const [s, e] of fences(lines)) {
    if (s <= b && e >= a) {
      a = Math.min(a, s);
      b = Math.max(b, e);
    }
  }
  if (QUOTE.test(lines[a]!)) while (a > 0 && QUOTE.test(lines[a - 1]!)) a--;
  if (QUOTE.test(lines[b]!)) while (b < lines.length - 1 && QUOTE.test(lines[b + 1]!)) b++;
  return [a, b];
}

function flatten(lines: string[], first: number): Item[] {
  const items: Item[] = [];
  let inCode = false;
  lines.forEach((line, i) => {
    const source = first + i;
    if (FENCE.test(line)) {
      inCode = !inCode;
      return;
    }
    if (inCode) {
      items.push({ indent: "", text: line, source, stripped: 0 });
      return;
    }
    let stripped = 0;
    let rest = line;
    const q = QUOTE.exec(rest);
    if (q) {
      stripped += q[0].length;
      rest = rest.slice(q[0].length);
      const head = CALLOUT_HEAD.exec(rest);
      if (head) {
        if (head[1]!.trim())
          items.push({ indent: "", text: head[1]!.trim(), source, stripped: line.length - head[1]!.length });
        return;
      }
    }
    const m = LINE_MARKER.exec(rest)!;
    stripped += m[0].length;
    items.push({ indent: m[1]!, text: rest.slice(m[0].length), source, stripped });
  });
  return items;
}

function render(type: BlockType, items: Item[]): { lines: string[]; prefixes: number[]; head: number } {
  const prefixes: number[] = [];
  const lines: string[] = [];
  const counters = new Map<number, number>();
  const empty = items.every((i) => i.text.trim() === "");
  const push = (prefix: string, text: string) => {
    prefixes.push(prefix.length);
    lines.push(prefix + text);
  };
  if (type === "callout") lines.push(empty ? "> [!note] " : "> [!note]");
  if (type === "code") lines.push("```");
  for (const it of items) {
    // An empty line being turned into something (the / menu) gets its marker.
    const blank = !empty && it.text.trim() === "";
    switch (type) {
      case "text":
        push("", it.text);
        break;
      case "h1":
      case "h2":
      case "h3":
        push(blank ? "" : "#".repeat(Number(type[1])) + " ", it.text);
        break;
      case "bullet":
      case "todo":
      case "numbered": {
        if (blank) {
          push("", "");
          break;
        }
        const depth = it.indent.length;
        for (const d of [...counters.keys()]) if (d > depth) counters.delete(d);
        const n = (counters.get(depth) ?? 0) + 1;
        counters.set(depth, n);
        push(it.indent + (type === "bullet" ? "- " : type === "todo" ? "- [ ] " : `${n}. `), it.text);
        break;
      }
      case "quote":
      case "callout":
        if (type === "callout" && empty) break;
        push(blank ? ">" : "> " + it.indent, blank ? "" : it.text);
        break;
      case "code":
        push("", it.indent + it.text);
        break;
    }
  }
  if (type === "code") lines.push("```");
  return { lines, prefixes, head: type === "callout" || type === "code" ? 1 : 0 };
}

export function convertBlock(doc: string, from: number, to: number, type: BlockType): TextEdit {
  const touched = lineRanges(doc, from, to);
  const all: { from: number; to: number }[] = [];
  for (let start = 0; ;) {
    const end = doc.indexOf("\n", start);
    all.push({ from: start, to: end === -1 ? doc.length : end });
    if (end === -1) break;
    start = end + 1;
  }
  const firstIdx = all.findIndex((l) => l.from === touched[0]!.from);
  const lastIdx = firstIdx + touched.length - 1;
  const texts = all.map((l) => doc.slice(l.from, l.to));
  const [a, b] = expand(texts, firstIdx, lastIdx);
  const items = flatten(texts.slice(a, b + 1), a);
  if (items.length === 0) items.push({ indent: "", text: "", source: a, stripped: 0 });
  const out = render(type, items);
  const insert = out.lines.join("\n");
  const blockFrom = all[a]!.from;
  const blockTo = all[b]!.to;
  const changes = [{ from: blockFrom, to: blockTo, insert }];

  if (from !== to) return { changes, selFrom: blockFrom, selTo: blockFrom + insert.length };

  // A cursor stays on its words. Empty blocks: callout → after "[!note] " (type the title),
  // code → the empty line inside.
  const lineStart = (k: number) => blockFrom + out.lines.slice(0, k).reduce((n, l) => n + l.length + 1, 0);
  if (items.every((i) => i.text.trim() === "")) {
    const k = type === "code" ? 1 : 0;
    const pos = lineStart(k) + out.lines[k]!.length;
    return { changes, selFrom: pos, selTo: pos };
  }
  const cursorLine = touched[0]!;
  const idx = items.findIndex((i) => i.source === firstIdx);
  if (idx === -1 || idx >= out.prefixes.length) {
    const pos = blockFrom + insert.length;
    return { changes, selFrom: pos, selTo: pos };
  }
  const it = items[idx]!;
  const k = idx + out.head;
  const col = Math.max(0, from - cursorLine.from - it.stripped);
  const pos =
    lineStart(k) + Math.min(out.prefixes[idx]! + (type === "code" ? it.indent.length : 0) + col, out.lines[k]!.length);
  return { changes, selFrom: pos, selTo: pos };
}
