// Comment threads and in-file markers. Pure (tested): no Obsidian imports.
//
// A thread lives in its own file, `.comments/<id>.json` (resolved: `.comments/archive/<id>.json`),
// so two people commenting at once never touch the same file. Comments on a part of a page (or
// a canvas text card) also leave a readable marker `[💬id]` in that text; the plugin shows it as
// a clickable badge. Whole-file comments and comments on canvas picture/file cards have no marker.

import { type Drawing, parseDrawing, serializeDrawing } from "./drawing/shapes";
import { COMMENTS_ARCHIVE_DIR, COMMENTS_DIR } from "@oddsidian/shared";
import { MENTION_RE, mentionIds, mentionToken } from "@oddsidian/shared/comments";

export { MENTION_RE, mentionIds, mentionToken, mentionsAsNames } from "@oddsidian/shared/comments";

/** Resolved threads are deleted once they've been resolved for this long. */
export const ARCHIVE_DAYS = 30;

export interface CommentMessage {
  /** Name as written (kept so the thread stays readable without Odd Identity). */
  author: string;
  /** Odd Identity profile id, when the author had one. */
  authorId?: string;
  /** ISO date. */
  at: string;
  /** Text as written; mentions are stored as `<@personId>` (see MENTION_RE). */
  text: string;
  /** Odd Identity ids mentioned in `text` (kept next to it so other plugins needn't parse). */
  mentions?: string[];
  /** Mentioned people who ticked ✓ "checked" on this message. */
  checkedBy?: string[];
}

/**
 * - `marker`: a `[💬id]` marker in the file's text (md, or a canvas text card).
 * - `node`: a canvas card without text (picture, file, link, group), by node id.
 * - `file`: the whole file.
 * - `cell`: a cell of an Odd Tables `.table` file, by row and column id.
 * - `point`: a spot on a canvas (not on a card), by canvas coordinates `x`, `y`.
 */
export type Anchor = "marker" | "node" | "file" | "cell" | "point";

export interface Thread {
  id: string;
  /** Vault path of the file the thread is about (kept up to date on rename). */
  path: string;
  anchor: Anchor;
  /** Canvas node id, for `node` anchors (and canvas text cards, for jumping to them). */
  node?: string;
  /** Table row and column ids, for `cell` anchors. */
  row?: string;
  col?: string;
  /** Canvas coordinates, for `point` anchors. */
  x?: number;
  y?: number;
  /** The text the comment is about (shortened), shown above the thread. */
  quote?: string;
  /** ISO date. */
  created: string;
  resolved?: { by: string; byId?: string; at: string };
  /** Shapes drawn on the picture (whole-file comments on pictures), shown over it while open. */
  drawing?: Drawing;
  messages: CommentMessage[];
}

// ---------------------------------------------------------------- ids and paths

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";
export const ID_PATTERN = "[a-z0-9]{4,16}";

/** A short random id that isn't taken yet. */
export function newId(taken: (id: string) => boolean, random: () => number = Math.random): string {
  for (let len = 6; ; len++) {
    for (let attempt = 0; attempt < 20; attempt++) {
      let id = "";
      for (let i = 0; i < len; i++) id += ID_CHARS[Math.floor(random() * ID_CHARS.length)];
      if (!taken(id)) return id;
    }
  }
}

export function threadPath(id: string, resolved: boolean): string {
  return `${resolved ? COMMENTS_ARCHIVE_DIR : COMMENTS_DIR}/${id}.json`;
}

/** `.comments/abc123.json` → `{id, resolved: false}`; anything else → null. */
export function parseThreadPath(path: string): { id: string; resolved: boolean } | null {
  const m = new RegExp(`^${COMMENTS_DIR}/(archive/)?(${ID_PATTERN})\\.json$`).exec(path);
  return m ? { id: m[2]!, resolved: Boolean(m[1]) } : null;
}

// ---------------------------------------------------------------- (de)serialising

/** Reads a thread file; null if it isn't one (broken JSON, missing fields). */
export function parseThread(text: string, fallbackId?: string): Thread | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : fallbackId;
  if (!id || typeof r.path !== "string" || !Array.isArray(r.messages)) return null;
  const messages: CommentMessage[] = [];
  for (const m of r.messages as unknown[]) {
    if (!m || typeof m !== "object") continue;
    const msg = m as Record<string, unknown>;
    if (typeof msg.text !== "string") continue;
    const message: CommentMessage = {
      author: typeof msg.author === "string" ? msg.author : "",
      at: typeof msg.at === "string" ? msg.at : "",
      text: msg.text
    };
    if (typeof msg.authorId === "string" && msg.authorId) message.authorId = msg.authorId;
    const mentions = mentionIds(message.text);
    if (mentions.length) message.mentions = mentions;
    const checked = strings(msg.checkedBy);
    if (checked.length) message.checkedBy = checked;
    messages.push(message);
  }
  const anchor: Anchor =
    r.anchor === "marker" ||
    r.anchor === "node" ||
    (r.anchor === "cell" && typeof r.row === "string") ||
    (r.anchor === "point" && isFiniteNumber(r.x) && isFiniteNumber(r.y))
      ? r.anchor
      : "file";
  const thread: Thread = {
    id,
    path: r.path,
    anchor,
    created: typeof r.created === "string" ? r.created : (messages[0]?.at ?? ""),
    messages
  };
  if (typeof r.node === "string") thread.node = r.node;
  if (typeof r.row === "string") thread.row = r.row;
  if (typeof r.col === "string") thread.col = r.col;
  if (anchor === "point") {
    thread.x = r.x as number;
    thread.y = r.y as number;
  }
  if (typeof r.quote === "string" && r.quote) thread.quote = r.quote;
  const drawing = parseDrawing(r.drawing);
  if (drawing) thread.drawing = drawing;
  const res = r.resolved as Record<string, unknown> | undefined;
  if (res && typeof res === "object" && typeof res.at === "string") {
    thread.resolved = { by: typeof res.by === "string" ? res.by : "", at: res.at };
    if (typeof res.byId === "string" && res.byId) thread.resolved.byId = res.byId;
  }
  return thread;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Stands in for the drawing until it's written one shape per line (see serializeDrawing). */
const DRAWING_SLOT = "@@odd-comments-drawing@@";

/** Stable key order and one message per block, so git diffs (and rare conflicts) stay readable. */
export function serializeThread(t: Thread): string {
  const out: Record<string, unknown> = { id: t.id, path: t.path, anchor: t.anchor };
  if (t.node) out.node = t.node;
  if (t.row) out.row = t.row;
  if (t.col) out.col = t.col;
  if (t.anchor === "point" && t.x !== undefined && t.y !== undefined) {
    out.x = Math.round(t.x);
    out.y = Math.round(t.y);
  }
  if (t.quote) out.quote = t.quote;
  out.created = t.created;
  if (t.resolved) {
    out.resolved = t.resolved.byId
      ? { by: t.resolved.by, byId: t.resolved.byId, at: t.resolved.at }
      : { by: t.resolved.by, at: t.resolved.at };
  }
  // Before the messages, so the slot is the first match (a message could quote it).
  if (t.drawing) out.drawing = DRAWING_SLOT;
  out.messages = t.messages.map((m) => {
    const o: Record<string, unknown> = { author: m.author };
    if (m.authorId) o.authorId = m.authorId;
    o.at = m.at;
    o.text = m.text;
    const mentions = mentionIds(m.text);
    if (mentions.length) o.mentions = mentions;
    if (m.checkedBy?.length) o.checkedBy = m.checkedBy;
    return o;
  });
  const json = JSON.stringify(out, null, 2);
  const drawing = t.drawing;
  return `${drawing ? json.replace(`"${DRAWING_SLOT}"`, () => serializeDrawing(drawing)) : json}\n`;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x !== ""))] : [];
}

// ---------------------------------------------------------------- mentions

export type TextPart = { text: string } | { mention: string };

/** A message's text cut into plain text and mentions, for drawing name pills. */
export function splitMentions(text: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(MENTION_RE)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ mention: m[1]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

/**
 * What the person typed (`@Ada Lovelace`, picked from the list or typed by hand) → stored text
 * (`<@ada-k3f9>`). Longest names first, so "@Ada Lovelace" wins over "@Ada"; case-insensitive;
 * the name must end at a word boundary ("@Adam" isn't Ada).
 */
export function encodeMentions(text: string, people: { id: string; name: string }[]): string {
  const named = people.filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  if (!named.length || !text.includes("@")) return text;
  let out = "";
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf("@", i);
    if (at === -1) break;
    out += text.slice(i, at);
    const before = at > 0 ? text[at - 1]! : "";
    const rest = text.slice(at + 1);
    const p = /[\p{L}\p{N}_]/u.test(before)
      ? undefined
      : named.find((x) => {
          const n = x.name.trim();
          return (
            rest.slice(0, n.length).toLowerCase() === n.toLowerCase() && !/^[\p{L}\p{N}_]/u.test(rest.slice(n.length))
          );
        });
    if (p) {
      out += mentionToken(p.id);
      i = at + 1 + p.name.trim().length;
    } else {
      out += "@";
      i = at + 1;
    }
  }
  return out + text.slice(i);
}

/** The `@query` being typed right before the caret (start of text or after a space), if any. */
export function mentionQuery(before: string): { start: number; query: string } | null {
  const m = /(^|\s)@([^\s@]{0,30}(?: [^\s@]{0,30})?)$/u.exec(before);
  if (!m) return null;
  return { start: m.index + m[1]!.length, query: m[2]! };
}

export interface OpenMention {
  thread: Thread;
  /** Index of the message in `thread.messages`. */
  index: number;
  message: CommentMessage;
}

/**
 * Mentions of `personId` still waiting for them: in an open thread and not ticked ✓.
 * Only an explicit ✓ (or resolving the thread) closes a mention; a reply doesn't. Oldest first.
 */
export function openMentions(threads: Thread[], personId: string): OpenMention[] {
  const out: OpenMention[] = [];
  for (const thread of threads) {
    if (thread.resolved) continue;
    thread.messages.forEach((message, index) => {
      if (mentionIds(message.text).includes(personId) && !message.checkedBy?.includes(personId)) {
        out.push({ thread, index, message });
      }
    });
  }
  return out.sort((a, b) => a.message.at.localeCompare(b.message.at));
}

/** The thread with `personId` added to (or removed from) one message's `checkedBy`. */
export function setChecked(t: Thread, index: number, personId: string, checked: boolean): Thread {
  return {
    ...t,
    messages: t.messages.map((m, i) => {
      if (i !== index) return m;
      const rest = (m.checkedBy ?? []).filter((id) => id !== personId);
      const next = checked ? [...rest, personId] : rest;
      const out: CommentMessage = { ...m };
      if (next.length) out.checkedBy = next;
      else delete out.checkedBy;
      return out;
    })
  };
}

// ---------------------------------------------------------------- markers

export function markerText(id: string): string {
  return `[💬${id}]`;
}

export interface MarkerMatch {
  id: string;
  from: number;
  to: number;
}

/** Every `[💬id]` in a text (offsets in UTF-16 code units, like CodeMirror and String). */
export function findMarkers(text: string): MarkerMatch[] {
  const out: MarkerMatch[] = [];
  const re = new RegExp(`\\[💬(${ID_PATTERN})\\]`, "g");
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push({ id: m[1]!, from: m.index, to: m.index + m[0].length });
  }
  return out;
}

/** Where the marker for a selection goes: right after it, or at the end of the cursor's line. */
export function markerInsertion(
  text: string,
  selFrom: number,
  selTo: number,
  id: string
): { at: number; insert: string } {
  let at = selTo;
  if (selFrom === selTo) {
    const nl = text.indexOf("\n", selTo);
    at = nl === -1 ? text.length : nl;
  } else {
    // A selection ending with spaces/newlines: put the marker after the last selected word.
    while (at > selFrom && /\s/.test(text[at - 1]!)) at--;
  }
  const before = at > 0 ? text[at - 1]! : "";
  const insert = (before && !/\s/.test(before) ? " " : "") + markerText(id);
  return { at, insert };
}

/** Appends a marker at the end of a canvas card's text. */
export function appendMarker(text: string, id: string): string {
  const trimmed = text.replace(/\s+$/, "");
  return trimmed ? `${trimmed} ${markerText(id)}` : markerText(id);
}

/** The range to delete for a marker, including the space put before it. */
export function markerRemovalRange(text: string, id: string): { from: number; to: number } | null {
  const m = findMarkers(text).find((x) => x.id === id);
  if (!m) return null;
  const from = m.from > 0 && text[m.from - 1] === " " ? m.from - 1 : m.from;
  return { from, to: m.to };
}

export function removeMarker(text: string, id: string): string {
  const r = markerRemovalRange(text, id);
  return r ? text.slice(0, r.from) + text.slice(r.to) : text;
}

/** Text without any markers, for quotes and previews. */
export function stripMarkers(text: string): string {
  return text.replace(new RegExp(` ?\\[💬${ID_PATTERN}\\]`, "g"), "");
}

/** Shortens the commented text for display: one line, markdown noise kept, max ~140 chars. */
export function makeQuote(text: string, max = 140): string | undefined {
  const flat = stripMarkers(text).replace(/\s+/g, " ").trim();
  if (!flat) return undefined;
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

// ---------------------------------------------------------------- canvas files

interface CanvasNodeData {
  id?: unknown;
  type?: unknown;
  text?: unknown;
}

/** Applies `edit` to one text node of a `.canvas` JSON; null when nothing changed. */
export function editCanvasNodeText(json: string, nodeId: string, edit: (text: string) => string): string | null {
  let data: { nodes?: CanvasNodeData[] };
  try {
    data = JSON.parse(json) as { nodes?: CanvasNodeData[] };
  } catch {
    return null;
  }
  const node = data.nodes?.find((n) => n.id === nodeId);
  if (!node || typeof node.text !== "string") return null;
  const next = edit(node.text);
  if (next === node.text) return null;
  node.text = next;
  // Obsidian writes canvases with tabs.
  return JSON.stringify(data, null, "\t");
}

/** Which canvas text card holds a marker, if any. */
export function canvasNodeWithMarker(json: string, id: string): string | null {
  try {
    const data = JSON.parse(json) as { nodes?: CanvasNodeData[] };
    const node = data.nodes?.find((n) => typeof n.text === "string" && findMarkers(n.text).some((m) => m.id === id));
    return typeof node?.id === "string" ? node.id : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- housekeeping

/** New path of a thread target after a file or folder rename, or null if unaffected. */
export function renamedPath(path: string, oldPath: string, newPath: string): string | null {
  if (path === oldPath) return newPath;
  if (path.startsWith(`${oldPath}/`)) return newPath + path.slice(oldPath.length);
  return null;
}

/** Resolved threads old enough to delete. */
export function isExpired(t: Thread, now: Date, days = ARCHIVE_DAYS): boolean {
  if (!t.resolved) return false;
  const at = Date.parse(t.resolved.at);
  return Number.isFinite(at) && now.getTime() - at > days * 24 * 3600 * 1000;
}

/** Threads of one file, in reading order (markers by position, then the rest oldest first). */
export function sortForFile(threads: Thread[], text: string | null): Thread[] {
  const pos = new Map<string, number>();
  if (text) for (const m of findMarkers(text)) if (!pos.has(m.id)) pos.set(m.id, m.from);
  return [...threads].sort((a, b) => {
    const pa = pos.get(a.id) ?? Infinity;
    const pb = pos.get(b.id) ?? Infinity;
    if (pa !== pb) return pa - pb;
    return a.created.localeCompare(b.created);
  });
}

/** Shortens a long file name in the middle so its start and its end (date, extension) stay
 *  visible: "Game_funding_grants_publishers_2027.xlsx" → "Game_funding_gr…2027.xlsx". */
export function middleEllipsis(name: string, max = 25): string {
  if (name.length <= max) return name;
  const tail = Math.floor((max - 1) * 0.4);
  return `${name.slice(0, max - 1 - tail)}…${name.slice(-tail)}`;
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", then the date. */
export function timeAgo(iso: string, now: Date): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (now.getTime() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 24 * 3600) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / (24 * 3600));
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const d = new Date(t);
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}
