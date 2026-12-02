// From commits + comment threads to the feed's items. Pure (tested): no Obsidian imports.
//
// - File changes are grouped by person into work sessions: a session goes on until the person
//   pauses for more than `gapMs` (~7 h, so 11pm–4am stays one), is cut by day when it runs over
//   24 h, and is cut where you marked things seen (a "seen batch" changes). One item per session,
//   at its last change.
// - Plugin and settings changes: one item per commit.
// - Comments: one item per run of messages in a thread (same gap rule, cut at what you've seen).
import type { CommentThreadInfo } from "@oddsidian/shared/comments";
import { type Commit, type FileChange, type VersionChange, pathKind, settingsLabel } from "./log";

export const HOUR = 3600_000;
export const DAY = 24 * HOUR;
export const SESSION_GAP = 7 * HOUR;

/** Local calendar day, e.g. "2026-12-02". */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- items

interface BaseItem {
  /** Stable id, for "clicked = seen" and expanding. */
  key: string;
  /** Where it sits in the feed (its last change), ms. */
  at: number;
  /** Author key (see `TimelineInput.authorOf`). */
  author: string;
  isNew: boolean;
}

export interface FilesItem extends BaseItem {
  kind: "files";
  start: number;
  changes: NetChange[];
  commits: string[];
}

export interface UpdateItem extends BaseItem {
  kind: "update";
  commit: string;
  plugins: VersionChange[];
  /** True when the lock file changed but its versions aren't known (yet). */
  pluginsChanged: boolean;
  /** Plain-language names of the settings files changed. */
  settings: string[];
}

export interface CommentItemMessage {
  index: number;
  author: string;
  at: number;
  text: string;
  isNew: boolean;
}

export interface CommentItem extends BaseItem {
  kind: "comment";
  threadId: string;
  path: string;
  quote?: string;
  resolved: boolean;
  /** The run starts the thread ("commented on…"), rather than continuing it ("replied on…"). */
  startsThread: boolean;
  messages: CommentItemMessage[];
  /** Everyone who wrote in this run, in order. */
  authors: string[];
}

export type Item = FilesItem | UpdateItem | CommentItem;
export type ItemKind = Item["kind"];

// ---------------------------------------------------------------- net file changes

export interface NetChange {
  status: "A" | "M" | "D" | "R";
  path: string;
  from?: string;
}

/**
 * What a run of changes adds up to, per file: added then edited = added, added then deleted =
 * nothing, renamed then deleted = the old name deleted… `changes` oldest first.
 */
export function netChanges(changes: FileChange[]): NetChange[] {
  const map = new Map<string, NetChange>();
  for (const c of changes) {
    const cur = map.get(c.path);
    if (c.status === "A") {
      map.set(c.path, cur?.status === "D" ? { status: "M", path: c.path } : { status: "A", path: c.path });
    } else if (c.status === "M") {
      if (!cur) map.set(c.path, { status: "M", path: c.path });
      else if (cur.status === "D") map.set(c.path, { status: "M", path: c.path });
    } else if (c.status === "D") {
      map.delete(c.path);
      if (cur?.status === "A") continue;
      if (cur?.status === "R" && cur.from) {
        if (map.get(cur.from)?.status !== "A") map.set(cur.from, { status: "D", path: cur.from });
        continue;
      }
      map.set(c.path, { status: "D", path: c.path });
    } else {
      const from = c.from ?? c.path;
      const prev = map.get(from);
      map.delete(from);
      if (prev?.status === "A") map.set(c.path, { status: "A", path: c.path });
      else {
        const original = prev?.status === "R" && prev.from ? prev.from : from;
        map.set(
          c.path,
          original === c.path ? { status: "M", path: c.path } : { status: "R", path: c.path, from: original }
        );
      }
    }
  }
  return [...map.values()].sort((a, b) => a.path.localeCompare(b.path));
}

// ---------------------------------------------------------------- summaries

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg", "heic", "tif", "tiff"]);

function ext(path: string): string {
  const base = path.split("/").pop() ?? path;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}

/** "Lore/Hero.md" → "Hero"; other files keep their extension. */
export function displayName(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.toLowerCase().endsWith(".md") ? base.slice(0, -3) : base;
}

export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

function noun(paths: string[]): [string, string] {
  if (paths.every((p) => IMAGE_EXT.has(ext(p)))) return ["picture", "pictures"];
  if (paths.every((p) => ext(p) === "md")) return ["note", "notes"];
  if (paths.every((p) => ext(p) === "canvas")) return ["canvas", "canvases"];
  return ["file", "files"];
}

/** In the order the feed lists them: added, deleted, edited, renamed. */
const VERBS: [NetChange["status"], string][] = [
  ["A", "added"],
  ["D", "deleted"],
  ["M", "edited"],
  ["R", "renamed"]
];
export const MAX_NAMED = 3;

/** "Hero" (same name, moved: "Hero (moved to Lore)"), or "Boss → Final Boss". */
export function renameText(c: NetChange): string {
  const from = c.from ?? c.path;
  if (displayName(from) === displayName(c.path)) {
    const to = folderOf(c.path);
    return `${displayName(c.path)} (moved to ${to || "the top folder"})`;
  }
  return `${displayName(from)} → ${displayName(c.path)}`;
}

/** The name a change is listed under. */
export function changeName(c: NetChange): string {
  return c.status === "R" ? renameText(c) : displayName(c.path);
}

export interface ChangeGroup {
  status: NetChange["status"];
  verb: string;
  changes: NetChange[];
}

/** One group per kind of change, in feed order; empty kinds left out. */
export function groupChanges(changes: NetChange[]): ChangeGroup[] {
  return VERBS.map(([status, verb]) => ({ status, verb, changes: changes.filter((c) => c.status === status) })).filter(
    (g) => g.changes.length
  );
}

/**
 * A group's names, cut short when long: "Combat, Level 2 and Boss", or
 * "p0.png, p1.png, p2.png and 9 other pictures". `cut` tells whether some were left out.
 */
export function shortList(changes: NetChange[], max = MAX_NAMED): { text: string; cut: boolean } {
  const names = changes.map(changeName);
  if (names.length <= max) {
    const text = names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    return { text, cut: false };
  }
  const rest = changes.slice(max);
  const [one, many] = noun(rest.map((c) => c.path));
  const other = rest.length === 1 ? `1 other ${one}` : `${rest.length} other ${many}`;
  return { text: `${names.slice(0, max).join(", ")} and ${other}`, cut: true };
}

// ---------------------------------------------------------------- how far back

/**
 * The oldest moment the feed shows: walk back until about `budget` changes are collected, but
 * always at least `minDays` and at most `maxDays` back. Quiet vaults show months, busy ones a
 * week or so. Returns ms.
 */
export function windowStart(commits: Commit[], now: number, budget: number, minDays: number, maxDays: number): number {
  const floor = now - maxDays * DAY;
  const minEnd = now - minDays * DAY;
  let total = 0;
  for (const c of [...commits].sort((a, b) => b.at - a.at)) {
    if (c.at < floor) break;
    total += Math.max(1, c.files.length);
    if (total >= budget && c.at <= minEnd) return c.at;
  }
  return floor;
}

// ---------------------------------------------------------------- building the feed

export interface TimelineInput {
  commits: Commit[];
  threads: CommentThreadInfo[];
  /** Commit → author key (Odd Identity id when known, else the email or name). */
  authorOf(c: Commit): string;
  /** Comment message → author key, same keys as `authorOf`. */
  messageAuthor(m: { author: string; authorId?: string }): string;
  isMine(author: string): boolean;
  /** Seen batch of a commit, or "new" when not seen yet. Sessions are cut where it changes. */
  batchOf(hash: string): number | "new";
  /** How many messages of a thread were seen. */
  seenMessages(threadId: string): number;
  /** Messages left out of the feed (mentions of you waiting on you: they're pinned on top). */
  hideMessage?(threadId: string, index: number): boolean;
  /** Plugin version changes of a commit touching the lock file / Odd Manager, when known. */
  versionsOf(hash: string): VersionChange[] | undefined;
  /** Items older than this are left out (ms). */
  since: number;
  /** Local calendar day of a moment, e.g. "2026-12-02" (injected so tests don't depend on the TZ). */
  dayOf(ms: number): string;
  gapMs?: number;
}

/** Every item of the feed, newest first. */
export function buildTimeline(input: TimelineInput): Item[] {
  const items: Item[] = [...fileSessions(input), ...updates(input), ...commentRuns(input)];
  return items.filter((i) => i.at >= input.since).sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
}

function isNewCommit(input: TimelineInput, c: Commit, author: string): boolean {
  return input.batchOf(c.hash) === "new" && !input.isMine(author);
}

function fileSessions(input: TimelineInput): FilesItem[] {
  const gap = input.gapMs ?? SESSION_GAP;
  const byAuthor = new Map<string, Commit[]>();
  for (const c of input.commits) {
    if (!c.files.some((f) => pathKind(f.path) === "file" || (f.from && pathKind(f.from) === "file"))) continue;
    const key = input.authorOf(c);
    byAuthor.set(key, [...(byAuthor.get(key) ?? []), c]);
  }
  const out: FilesItem[] = [];
  for (const [author, list] of byAuthor) {
    list.sort((a, b) => a.at - b.at);
    const sessions: Commit[][] = [];
    let cur: Commit[] = [];
    for (const c of list) {
      const prev = cur[cur.length - 1];
      if (prev && (c.at - prev.at > gap || input.batchOf(c.hash) !== input.batchOf(prev.hash))) {
        sessions.push(cur);
        cur = [];
      }
      cur.push(c);
    }
    if (cur.length) sessions.push(cur);

    for (const session of sessions.flatMap((s) => splitLong(s, input.dayOf))) {
      const changes = netChanges(
        session.flatMap((c) =>
          c.files.filter((f) => pathKind(f.path) === "file" || (f.from && pathKind(f.from) === "file"))
        )
      );
      if (!changes.length) continue;
      out.push({
        kind: "files",
        key: `f:${session[0]!.hash}`,
        at: session[session.length - 1]!.at,
        start: session[0]!.at,
        author,
        isNew: session.some((c) => isNewCommit(input, c, author)),
        changes,
        commits: session.map((c) => c.hash)
      });
    }
  }
  return out;
}

/** A session longer than a day is cut into one per calendar day. */
function splitLong(session: Commit[], dayOf: (ms: number) => string): Commit[][] {
  const first = session[0];
  const last = session[session.length - 1];
  if (!first || !last || last.at - first.at <= DAY) return [session];
  const out: Commit[][] = [];
  for (const c of session) {
    const cur = out[out.length - 1];
    if (cur && dayOf(cur[0]!.at) === dayOf(c.at)) cur.push(c);
    else out.push([c]);
  }
  return out;
}

function updates(input: TimelineInput): UpdateItem[] {
  const out: UpdateItem[] = [];
  for (const c of input.commits) {
    const kinds = c.files.map((f) => pathKind(f.path));
    const touchesPlugins = kinds.includes("lock") || kinds.includes("manager");
    const settings = [
      ...new Set(c.files.filter((f) => pathKind(f.path) === "settings").map((f) => settingsLabel(f.path)))
    ];
    if (!touchesPlugins && !settings.length) continue;
    const plugins = input.versionsOf(c.hash) ?? [];
    const author = input.authorOf(c);
    out.push({
      kind: "update",
      key: `u:${c.hash}`,
      at: c.at,
      author,
      isNew: isNewCommit(input, c, author),
      commit: c.hash,
      plugins,
      pluginsChanged: touchesPlugins,
      settings
    });
  }
  return out;
}

function commentRuns(input: TimelineInput): CommentItem[] {
  const gap = input.gapMs ?? SESSION_GAP;
  const out: CommentItem[] = [];
  for (const t of input.threads) {
    const seen = input.seenMessages(t.id);
    const runs: CommentItemMessage[][] = [];
    t.messages.forEach((m, index) => {
      const at = Date.parse(m.at);
      if (!Number.isFinite(at) || input.hideMessage?.(t.id, index)) return;
      const author = input.messageAuthor(m);
      const msg: CommentItemMessage = {
        index,
        author,
        at,
        text: m.text,
        isNew: index >= seen && !input.isMine(author)
      };
      const cur = runs[runs.length - 1];
      const prev = cur?.[cur.length - 1];
      // A new run after a long pause, or where what you've seen ends.
      if (!cur || !prev || at - prev.at > gap || (prev.index < seen && index >= seen)) runs.push([msg]);
      else cur.push(msg);
    });
    for (const run of runs) {
      const last = run[run.length - 1]!;
      out.push({
        kind: "comment",
        key: `c:${t.id}:${run[0]!.index}`,
        at: last.at,
        author: run[0]!.author,
        isNew: run.some((m) => m.isNew),
        threadId: t.id,
        path: t.path,
        ...(t.quote ? { quote: t.quote } : {}),
        resolved: Boolean(t.resolved),
        startsThread: run[0]!.index === 0,
        messages: run,
        authors: [...new Set(run.map((m) => m.author))]
      });
    }
  }
  return out;
}

/** Which filter chip shows an item. */
export type Filter = "all" | "comments" | "updates" | "files";

export function matchesFilter(item: Item, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "comments") return item.kind === "comment";
  if (filter === "updates") return item.kind === "update";
  return item.kind === "files";
}
