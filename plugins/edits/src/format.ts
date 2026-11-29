// Markdown edits as pure functions on the note's text. Offsets in `changes` are into the
// original text (applied together); the selection is in the resulting text.
import { type Color, type ColorKind, findHighlights, prefixFor } from "./colors";

export interface Change {
  from: number;
  to: number;
  insert: string;
}

export interface TextEdit {
  changes: Change[];
  selFrom: number;
  selTo: number;
}

export type ColorStyle = { color: Color; kind: ColorKind } | "plain" | "none";

/** Start/end offsets of each line touched by [from, to] (a selection ending at a line start skips that line). */
export function lineRanges(doc: string, from: number, to: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let start = doc.lastIndexOf("\n", from - 1) + 1;
  const last = to > from && doc[to - 1] === "\n" ? to - 1 : to;
  for (;;) {
    let end = doc.indexOf("\n", start);
    if (end === -1) end = doc.length;
    out.push({ from: start, to: end });
    if (end >= last || end === doc.length) break;
    start = end + 1;
  }
  return out;
}

/** Heading, list, checkbox and quote markers at the start of a line. */
const BLOCK_PREFIX = /^\s*(?:(?:>\s?)+|#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)*/;

/** The part of a selection on each line, skipping block markers, blank lines and outer spaces. */
function segments(doc: string, from: number, to: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (const line of lineRanges(doc, from, to)) {
    let a = Math.max(from, line.from);
    let b = Math.min(to, line.to);
    if (a === line.from) a += BLOCK_PREFIX.exec(doc.slice(line.from, line.to))![0].length;
    while (a < b && /\s/.test(doc[a]!)) a++;
    while (b > a && /\s/.test(doc[b - 1]!)) b--;
    if (b > a) out.push({ from: a, to: b });
  }
  return out;
}

function runLength(doc: string, at: number, dir: 1 | -1, ch: string): number {
  let n = 0;
  for (let i = dir === 1 ? at : at - 1; i >= 0 && i < doc.length && doc[i] === ch; i += dir) n++;
  return n;
}

/** Is `marker` present in a run of its character? Tells italic * from bold ** (*** is both). */
function runHas(run: number, marker: string): boolean {
  if (marker === "*" || marker === "_") return run === 1 || run >= 3;
  if (marker === "**" || marker === "__") return run >= 2;
  return run >= marker.length;
}

function wrappedOutside(doc: string, s: { from: number; to: number }, marker: string): boolean {
  const ch = marker[0]!;
  return runHas(runLength(doc, s.from, -1, ch), marker) && runHas(runLength(doc, s.to, 1, ch), marker);
}

function wrappedInside(doc: string, s: { from: number; to: number }, marker: string): boolean {
  if (s.to - s.from <= marker.length * 2) return false;
  const ch = marker[0]!;
  return runHas(runLength(doc, s.from, 1, ch), marker) && runHas(runLength(doc, s.to, -1, ch), marker);
}

/** Bold, italic, strikethrough, code…: wraps the selection, or unwraps it if already wrapped. */
export function toggleInline(doc: string, from: number, to: number, marker: string): TextEdit {
  const m = marker.length;
  if (from === to) {
    return { changes: [{ from, to, insert: marker + marker }], selFrom: from + m, selTo: from + m };
  }
  const segs = segments(doc, from, to);
  if (segs.length === 0) return { changes: [], selFrom: from, selTo: to };
  const changes: Change[] = [];
  if (segs.every((s) => wrappedOutside(doc, s, marker))) {
    for (const s of segs) {
      changes.push({ from: s.from - m, to: s.from, insert: "" }, { from: s.to, to: s.to + m, insert: "" });
    }
  } else if (segs.every((s) => wrappedInside(doc, s, marker))) {
    for (const s of segs) {
      changes.push({ from: s.from, to: s.from + m, insert: "" }, { from: s.to - m, to: s.to, insert: "" });
    }
  } else {
    for (const s of segs)
      changes.push({ from: s.from, to: s.from, insert: marker }, { from: s.to, to: s.to, insert: marker });
  }
  return { changes, ...selectionAround(changes, segs[0]!.from, segs[segs.length - 1]!.to) };
}

/** Maps an original range through the changes: the new selection covering the edited text. */
function selectionAround(changes: Change[], from: number, to: number): { selFrom: number; selTo: number } {
  const map = (pos: number, assoc: -1 | 1) => {
    let out = pos;
    for (const c of changes) {
      if (c.to < pos || (c.to === pos && c.from < pos) || (c.from === pos && c.to === pos && assoc === 1)) {
        out += c.insert.length - (c.to - c.from);
      } else if (c.from < pos && c.to > pos) {
        out += c.from - pos + (assoc === 1 ? c.insert.length : 0);
      }
    }
    return out;
  };
  // Wrapping: inserted markers at the edges stay outside the selection.
  return { selFrom: map(from, 1), selTo: map(to, -1) };
}

/** Highlight colour / text colour / plain highlight / none, on the selection (per line). */
export function setColor(doc: string, from: number, to: number, style: ColorStyle): TextEdit {
  const changes: Change[] = [];
  let selFrom: number | null = null;
  let selTo = to;
  const prefix = style === "plain" || style === "none" ? "" : prefixFor(style.color, style.kind);
  const ranges = from === to ? [{ from, to }] : segments(doc, from, to);
  for (const seg of ranges) {
    const lineFrom = doc.lastIndexOf("\n", seg.from - 1) + 1;
    let lineTo = doc.indexOf("\n", seg.from);
    if (lineTo === -1) lineTo = doc.length;
    const span = findHighlights(doc.slice(lineFrom, lineTo))
      .map((s) => ({ ...s, from: s.from + lineFrom, to: s.to + lineFrom }))
      .find((s) => (seg.from < seg.to ? seg.from >= s.from && seg.to <= s.to : seg.from > s.from && seg.from < s.to));
    if (span) {
      const contentFrom = span.from + 2;
      const contentTo = span.to - 2;
      const oldPrefixEnd = contentFrom + (span.prefix?.length ?? 0);
      if (style === "none") {
        changes.push({ from: span.from, to: oldPrefixEnd, insert: "" }, { from: contentTo, to: span.to, insert: "" });
      } else {
        changes.push({ from: contentFrom, to: oldPrefixEnd, insert: prefix });
      }
      selFrom ??= oldPrefixEnd;
      selTo = contentTo;
    } else if (style !== "none" && seg.from < seg.to) {
      changes.push({ from: seg.from, to: seg.from, insert: "==" + prefix }, { from: seg.to, to: seg.to, insert: "==" });
      selFrom ??= seg.from;
      selTo = seg.to;
    }
  }
  if (selFrom === null) return { changes, selFrom: from, selTo: to };
  return { changes, ...selectionAround(changes, selFrom, selTo) };
}

/** Makes the touched lines headings of `level` (0 = normal text). */
export function setHeading(doc: string, from: number, to: number, level: number): TextEdit {
  const changes: Change[] = [];
  for (const line of lineRanges(doc, from, to)) {
    const old = /^#{1,6}[ \t]+|^#{1,6}$/.exec(doc.slice(line.from, line.to))?.[0] ?? "";
    const next = level > 0 ? "#".repeat(level) + " " : "";
    if (old !== next) changes.push({ from: line.from, to: line.from + old.length, insert: next });
  }
  return { changes, ...selectionAround(changes, from, to) };
}

/** Sets the block marker of the touched lines ("- ", "1. ", "- [ ] ", "> ", "# "…), replacing the old one. */
export function setLinePrefix(doc: string, from: number, to: number, prefix: string): TextEdit {
  const changes: Change[] = [];
  let n = 1;
  for (const line of lineRanges(doc, from, to)) {
    const text = doc.slice(line.from, line.to);
    const indent = /^\s*/.exec(text)![0];
    const old = BLOCK_PREFIX.exec(text)![0];
    const next = indent + (prefix === "1. " ? `${n++}. ` : prefix);
    if (old !== next) changes.push({ from: line.from, to: line.from + old.length, insert: next });
  }
  return { changes, ...selectionAround(changes, from, to) };
}

/** Wraps the touched lines in a callout (> [!type]), or changes the type of the callout they're in. */
export function makeCallout(doc: string, from: number, to: number, type: string): TextEdit {
  const lines = lineRanges(doc, from, to);
  const first = lines[0]!;
  // Inside a callout already (on any of its lines)? Find its first line.
  let top = first;
  while (doc.slice(top.from, top.to).startsWith(">") && top.from > 0) {
    const prevFrom = doc.lastIndexOf("\n", top.from - 2) + 1;
    if (!doc.slice(prevFrom, top.from - 1).startsWith(">")) break;
    top = { from: prevFrom, to: top.from - 1 };
  }
  const head = /^>\s*\[!([^\]]*)\]/.exec(doc.slice(top.from, top.to));
  if (head) {
    const typeFrom = top.from + head[0].indexOf("[!") + 2;
    const changes = [{ from: typeFrom, to: typeFrom + head[1]!.length, insert: type }];
    return { changes, ...selectionAround(changes, from, to) };
  }
  const emptyBody = lines.length === 1 && doc.slice(first.from, first.to).trim() === "";
  const body = lines.map((l) => {
    const t = doc.slice(l.from, l.to);
    return t.trim() === "" ? (emptyBody ? "> " : ">") : `> ${t}`;
  });
  const header = `> [!${type}]\n`;
  const insert = header + body.join("\n");
  const blockFrom = first.from;
  const blockTo = lines[lines.length - 1]!.to;
  const end = blockFrom + insert.length;
  return {
    changes: [{ from: blockFrom, to: blockTo, insert }],
    selFrom: emptyBody ? end : blockFrom + header.length,
    selTo: end
  };
}

/** The next free footnote number ([^1], [^2]…). */
export function nextFootnote(doc: string): number {
  let max = 0;
  for (const m of doc.matchAll(/\[\^(\d+)\]/g)) max = Math.max(max, Number(m[1]));
  return max + 1;
}

/** Adds [^n] at `at` and its definition at the end of the note; the cursor goes to the definition. */
export function addFootnote(doc: string, at: number): TextEdit {
  const n = nextFootnote(doc);
  const ref = `[^${n}]`;
  const trimmed = doc.replace(/\s+$/, "");
  const pos = Math.min(at, trimmed.length);
  const lastLine = trimmed.slice(trimmed.lastIndexOf("\n") + 1);
  const sep = /^\[\^[^\]]+\]:/.test(lastLine) ? "\n" : "\n\n";
  const def = `${sep}[^${n}]: `;
  const end = trimmed.length + ref.length + def.length;
  return {
    changes: [
      { from: pos, to: pos, insert: ref },
      { from: trimmed.length, to: doc.length, insert: def }
    ],
    selFrom: end,
    selTo: end
  };
}

/**
 * Inserts a multi-line block (code, table, divider…) at the line of `at`: replaces that line if
 * it's blank, otherwise goes on a new line after it. `cursor` is an offset into `block`.
 */
export function insertBlock(doc: string, at: number, block: string, cursor = block.length): TextEdit {
  const lineFrom = doc.lastIndexOf("\n", at - 1) + 1;
  let lineTo = doc.indexOf("\n", at);
  if (lineTo === -1) lineTo = doc.length;
  const blank = doc.slice(lineFrom, lineTo).trim() === "";
  if (blank) {
    // A divider or table right under a paragraph would join it: keep a blank line between.
    const prevLine = doc.slice(doc.lastIndexOf("\n", lineFrom - 2) + 1, Math.max(lineFrom - 1, 0));
    const pad = lineFrom > 0 && prevLine.trim() !== "" && /^(---|\|)/.test(block) ? "\n" : "";
    const insert = pad + block;
    const pos = lineFrom + pad.length + cursor;
    return { changes: [{ from: lineFrom, to: lineTo, insert }], selFrom: pos, selTo: pos };
  }
  const pad = /^(---|\|)/.test(block) ? "\n\n" : "\n";
  const pos = lineTo + pad.length + cursor;
  return { changes: [{ from: lineTo, to: lineTo, insert: pad + block }], selFrom: pos, selTo: pos };
}

/** Text with the edit applied (for tests and for computing the next step). */
export function applyEdit(doc: string, edit: TextEdit): string {
  const sorted = [...edit.changes].sort((a, b) => b.from - a.from || b.to - a.to);
  let out = doc;
  for (const c of sorted) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}
