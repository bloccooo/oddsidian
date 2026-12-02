// Odd Presence: who's looking at / editing what, through the relay. Pure (tested): no
// Obsidian imports, used by the relay hub and the plugin. Design: PRESENCE.md.

import { PERSON_ID_PATTERN } from "./people";

export const PRESENCE_PROTOCOL = 1;

/** WebSocket path on the relay (`http` → `ws` in the URL). */
export function presencePath(vault: string): string {
  return `/api/vaults/${encodeURIComponent(vault)}/presence`;
}

/** `https://x.com` + `cembro` → `wss://x.com/api/vaults/cembro/presence`. */
export function presenceUrl(relayUrl: string, vault: string): string {
  return relayUrl.replace(/^http/, "ws") + presencePath(vault);
}

export const PRESENCE_LIMITS = {
  messageBytes: 64 * 1024,
  viewing: 50,
  dirty: 1000,
  pathLength: 1024,
  clientsPerVault: 100,
  /** The client must say hello within this. */
  helloMs: 5_000,
  /** Client pings this often… */
  pingMs: 25_000,
  /** …and is dropped (relay) / reconnects (client) after this much silence. */
  silenceMs: 70_000,
  /** How long the relay remembers a disconnected computer's unsynced files. */
  offlineMs: 7 * 24 * 60 * 60 * 1000
} as const;

/** WebSocket close codes used by the relay. */
export const PRESENCE_CLOSE = {
  unauthorized: 4401,
  badMessage: 4400,
  full: 4429,
  /** The same computer connected again (an old socket is replaced). */
  replaced: 4409
} as const;

export interface PresenceState {
  /** Files on screen (the shown tab of every tab group). */
  viewing: string[];
  /** Input within the team's activity window. */
  active: boolean;
  /** Files with changes not synced yet (Odd Git Sync). */
  dirty: string[];
}

export interface Peer {
  /** Random id of a computer (stable per device + vault). */
  client: string;
  /** Odd Identity profile id. */
  person: string;
  /** False: disconnected, kept because it had unsynced files. */
  online: boolean;
  state: PresenceState;
  /** ISO time of the last news from this computer. */
  seen: string;
}

export type ClientMessage =
  | { t: "hello"; v: number; token: string; client: string; person: string; visible: boolean; state: PresenceState }
  | { t: "state"; state: PresenceState }
  | { t: "ping" };

export type ServerMessage =
  | { t: "welcome"; peers: Peer[] }
  | { t: "peer"; peer: Peer }
  | { t: "gone"; client: string }
  | { t: "pong" }
  | { t: "error"; message: string };

export const EMPTY_STATE: PresenceState = { viewing: [], active: false, dirty: [] };

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const PERSON_ID = new RegExp(`^${PERSON_ID_PATTERN}$`);

export function isClientId(v: unknown): v is string {
  return typeof v === "string" && CLIENT_ID.test(v);
}

/** A new random client id. */
export function newClientId(random: () => number = Math.random): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let id = "";
  for (let i = 0; i < 16; i++) id += chars[Math.floor(random() * chars.length)];
  return id;
}

function paths(v: unknown, max: number): string[] | null {
  if (!Array.isArray(v) || v.length > max) return null;
  const out = new Set<string>();
  for (const p of v) {
    if (typeof p !== "string" || !p || p.length > PRESENCE_LIMITS.pathLength) return null;
    out.add(p);
  }
  return [...out].sort();
}

/** A valid state (paths deduplicated and sorted), or null. */
export function parseState(v: unknown): PresenceState | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const viewing = paths(r.viewing, PRESENCE_LIMITS.viewing);
  const dirty = paths(r.dirty, PRESENCE_LIMITS.dirty);
  if (!viewing || !dirty || typeof r.active !== "boolean") return null;
  return { viewing, active: r.active, dirty };
}

function json(text: string): Record<string, unknown> | null {
  if (text.length > PRESENCE_LIMITS.messageBytes) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** What the relay accepts from a client; null = invalid (the relay closes the socket). */
export function parseClientMessage(text: string): ClientMessage | null {
  const m = json(text);
  if (!m) return null;
  switch (m.t) {
    case "ping":
      return { t: "ping" };
    case "state": {
      const state = parseState(m.state);
      return state ? { t: "state", state } : null;
    }
    case "hello": {
      const state = parseState(m.state);
      if (
        typeof m.v !== "number" ||
        typeof m.token !== "string" ||
        !isClientId(m.client) ||
        typeof m.person !== "string" ||
        !PERSON_ID.test(m.person) ||
        typeof m.visible !== "boolean" ||
        !state
      ) {
        return null;
      }
      return { t: "hello", v: m.v, token: m.token, client: m.client, person: m.person, visible: m.visible, state };
    }
    default:
      return null;
  }
}

function parsePeer(v: unknown): Peer | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const state = parseState(r.state);
  if (!isClientId(r.client) || typeof r.person !== "string" || !PERSON_ID.test(r.person)) return null;
  if (typeof r.online !== "boolean" || typeof r.seen !== "string" || !state) return null;
  return { client: r.client, person: r.person, online: r.online, state, seen: r.seen };
}

/** What the plugin accepts from the relay; null = ignore. */
export function parseServerMessage(text: string): ServerMessage | null {
  const m = json(text);
  if (!m) return null;
  switch (m.t) {
    case "pong":
      return { t: "pong" };
    case "gone":
      return isClientId(m.client) ? { t: "gone", client: m.client } : null;
    case "error":
      return { t: "error", message: typeof m.message === "string" ? m.message : "error" };
    case "peer": {
      const peer = parsePeer(m.peer);
      return peer ? { t: "peer", peer } : null;
    }
    case "welcome": {
      if (!Array.isArray(m.peers)) return null;
      return { t: "welcome", peers: m.peers.map(parsePeer).filter((p): p is Peer => p !== null) };
    }
    default:
      return null;
  }
}

export function sameState(a: PresenceState, b: PresenceState): boolean {
  return a.active === b.active && sameList(a.viewing, b.viewing) && sameList(a.dirty, b.dirty);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// ---------------------------------------------------------------- what the plugin shows

/** One person, all their computers merged. */
export interface PersonPresence {
  person: string;
  /** This person is the one using this computer (their other computers included). */
  self: boolean;
  /** At least one computer connected. */
  online: boolean;
  /** At least one connected computer with recent input. */
  active: boolean;
  /** Files on screen of connected, active computers. */
  viewing: string[];
  /** Unsynced files of every computer (offline ones included). */
  dirty: string[];
  /** Unsynced files only known from disconnected computers. */
  offlineDirty: string[];
  /** Latest news (ISO). */
  seen: string;
}

/** Someone shown on a file. */
export interface FilePresence {
  person: string;
  self: boolean;
  /** On screen right now (online + active). */
  viewing: boolean;
  dirty: boolean;
  /** Only an offline computer has it dirty. */
  offline: boolean;
}

export interface PresenceSummary {
  /** Sorted: active first, then idle, then offline; by person id inside. */
  people: PersonPresence[];
  /** Path → people shown on it. */
  files: Map<string, FilePresence[]>;
  /** Paths unsynced on 2+ computers (this one included). */
  conflicts: Set<string>;
  /** Path → people whose *other* computers have it unsynced (for the soft lock warnings). */
  othersDirty: Map<string, string[]>;
}

/**
 * What to show, from the relay's peers. `client` is this computer: hidden unless `seeYourself`
 * (warnings never count it). `localDirty` is this computer's unsynced files, straight from Odd
 * Git Sync (so conflicts work even when this computer is hidden from teammates).
 */
export function summarize(
  peers: Iterable<Peer>,
  opts: { client: string; me: string | null; seeYourself: boolean; localDirty: Iterable<string> }
): PresenceSummary {
  const byPerson = new Map<string, PersonPresence>();
  const onlineDirtyOf = new Map<string, Set<string>>();
  const dirtyCount = new Map<string, number>();
  const othersDirty = new Map<string, string[]>();
  for (const p of new Set(opts.localDirty)) dirtyCount.set(p, 1);

  for (const peer of peers) {
    const mine = peer.client === opts.client;
    if (!mine) {
      for (const path of peer.state.dirty) {
        dirtyCount.set(path, (dirtyCount.get(path) ?? 0) + 1);
        const list = othersDirty.get(path) ?? [];
        if (!list.includes(peer.person)) othersDirty.set(path, [...list, peer.person]);
      }
    }
    if (mine && !opts.seeYourself) continue;
    let pp = byPerson.get(peer.person);
    if (!pp) {
      pp = {
        person: peer.person,
        self: peer.person === opts.me,
        online: false,
        active: false,
        viewing: [],
        dirty: [],
        offlineDirty: [],
        seen: peer.seen
      };
      byPerson.set(peer.person, pp);
    }
    if (peer.seen > pp.seen) pp.seen = peer.seen;
    if (peer.online) {
      pp.online = true;
      const set = onlineDirtyOf.get(peer.person) ?? new Set<string>();
      for (const f of peer.state.dirty) set.add(f);
      onlineDirtyOf.set(peer.person, set);
      if (peer.state.active) {
        pp.active = true;
        pp.viewing = union(pp.viewing, peer.state.viewing);
      }
    } else {
      pp.offlineDirty = union(pp.offlineDirty, peer.state.dirty);
    }
    pp.dirty = union(pp.dirty, peer.state.dirty);
  }

  const people = [...byPerson.values()].map((p) => ({
    ...p,
    // A file unsynced on an online computer too isn't "only offline".
    offlineDirty: p.offlineDirty.filter((f) => !onlineDirtyOf.get(p.person)?.has(f))
  }));
  people.sort((a, b) => rank(a) - rank(b) || a.person.localeCompare(b.person));

  const files = new Map<string, FilePresence[]>();
  for (const p of people) {
    const add = (path: string) => {
      if (files.get(path)?.some((f) => f.person === p.person)) return;
      files.set(path, [
        ...(files.get(path) ?? []),
        {
          person: p.person,
          self: p.self,
          viewing: p.viewing.includes(path),
          dirty: p.dirty.includes(path),
          offline: p.offlineDirty.includes(path)
        }
      ]);
    };
    for (const path of p.viewing) add(path);
    for (const path of p.dirty) add(path);
  }

  const conflicts = new Set([...dirtyCount].filter(([, n]) => n >= 2).map(([path]) => path));
  return { people, files, conflicts, othersDirty };
}

function rank(p: PersonPresence): number {
  return p.active ? 0 : p.online ? 1 : 2;
}

function union(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}
