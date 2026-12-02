// Presence hub: who has which files on screen / unsynced, per vault. Memory only (a restart
// just makes everyone reconnect and resend; offline computers' unsynced files are forgotten).
// Transport-free: sockets are anything with send/close, so tests use fakes. Design: PRESENCE.md.

import {
  EMPTY_STATE,
  PRESENCE_CLOSE,
  PRESENCE_LIMITS,
  PRESENCE_PROTOCOL,
  type Peer,
  type PresenceState,
  type ServerMessage,
  parseClientMessage,
  sameState
} from "@oddsidian/shared";
import { tokenMatches } from "./auth";

export interface HubSocket {
  send(text: string): void;
  close(code: number, reason: string): void;
}

interface Conn {
  sock: HubSocket;
  opened: number;
  heard: number;
  /** Set once the hello is accepted. */
  client: string | null;
}

interface Entry {
  client: string;
  person: string;
  visible: boolean;
  state: PresenceState;
  /** Connected socket, null when offline (kept for its unsynced files). */
  sock: HubSocket | null;
  seen: number;
}

export class PresenceHub {
  private readonly conns = new Map<HubSocket, Conn>();
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly tokens: readonly string[],
    private readonly now: () => number = Date.now
  ) {}

  open(sock: HubSocket): void {
    const t = this.now();
    this.conns.set(sock, { sock, opened: t, heard: t, client: null });
  }

  message(sock: HubSocket, text: string): void {
    const conn = this.conns.get(sock);
    if (!conn) return;
    conn.heard = this.now();
    const msg = parseClientMessage(text);
    if (!msg) return this.kick(sock, PRESENCE_CLOSE.badMessage, "invalid message");

    if (!conn.client) {
      if (msg.t !== "hello" || !tokenMatches(msg.token, this.tokens)) {
        return this.kick(sock, PRESENCE_CLOSE.unauthorized, "unauthorized");
      }
      if (msg.v !== PRESENCE_PROTOCOL) return this.kick(sock, PRESENCE_CLOSE.badMessage, "update Odd Presence");
      const previous = this.entries.get(msg.client);
      if (!previous?.sock && this.onlineCount() >= PRESENCE_LIMITS.clientsPerVault) {
        return this.kick(sock, PRESENCE_CLOSE.full, "too many people connected");
      }
      if (previous?.sock) {
        // The same computer again (reconnect before the old socket timed out): replace it.
        const old = previous.sock;
        this.conns.delete(old);
        old.close(PRESENCE_CLOSE.replaced, "connected again");
      }
      if (previous && previous.visible && !msg.visible) this.broadcast({ t: "gone", client: msg.client });
      conn.client = msg.client;
      const entry: Entry = {
        client: msg.client,
        person: msg.person,
        visible: msg.visible,
        state: msg.state,
        sock,
        seen: this.now()
      };
      this.entries.set(msg.client, entry);
      this.send(sock, { t: "welcome", peers: this.visiblePeers() });
      if (entry.visible) this.broadcast({ t: "peer", peer: this.peer(entry) }, sock);
      return;
    }

    const entry = this.entries.get(conn.client);
    if (!entry || entry.sock !== sock) return;
    switch (msg.t) {
      case "ping":
        return this.send(sock, { t: "pong" });
      case "state":
        entry.seen = this.now();
        if (sameState(entry.state, msg.state)) return;
        entry.state = msg.state;
        if (entry.visible) this.broadcast({ t: "peer", peer: this.peer(entry) });
        return;
      case "hello":
        return; // already connected
    }
  }

  /** The socket closed (or was dropped). Safe to call twice. */
  close(sock: HubSocket): void {
    const conn = this.conns.get(sock);
    if (!conn) return;
    this.conns.delete(sock);
    if (!conn.client) return;
    const entry = this.entries.get(conn.client);
    if (!entry || entry.sock !== sock) return;
    entry.sock = null;
    entry.seen = this.now();
    if (entry.visible && entry.state.dirty.length > 0) {
      // Keep its unsynced files: the real conflict risk is someone who left without syncing.
      entry.state = { ...EMPTY_STATE, dirty: entry.state.dirty };
      this.broadcast({ t: "peer", peer: this.peer(entry) });
    } else {
      this.entries.delete(entry.client);
      if (entry.visible) this.broadcast({ t: "gone", client: entry.client });
    }
  }

  /** Call every few seconds: hello timeout, silent sockets, expired offline entries. */
  tick(): void {
    const t = this.now();
    for (const conn of [...this.conns.values()]) {
      if (!conn.client && t - conn.opened > PRESENCE_LIMITS.helloMs) {
        this.kick(conn.sock, PRESENCE_CLOSE.unauthorized, "no hello");
      } else if (t - conn.heard > PRESENCE_LIMITS.silenceMs) {
        this.kick(conn.sock, 1001, "silent too long");
      }
    }
    for (const entry of [...this.entries.values()]) {
      if (!entry.sock && t - entry.seen > PRESENCE_LIMITS.offlineMs) {
        this.entries.delete(entry.client);
        if (entry.visible) this.broadcast({ t: "gone", client: entry.client });
      }
    }
  }

  /** For tests and logs. */
  stats(): { sockets: number; online: number; offline: number } {
    const online = this.onlineCount();
    return { sockets: this.conns.size, online, offline: this.entries.size - online };
  }

  private kick(sock: HubSocket, code: number, reason: string) {
    try {
      sock.close(code, reason);
    } catch {
      // already closed
    }
    this.close(sock);
  }

  private onlineCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.sock) n++;
    return n;
  }

  private peer(e: Entry): Peer {
    return { client: e.client, person: e.person, online: e.sock !== null, state: e.state, seen: iso(e.seen) };
  }

  private visiblePeers(): Peer[] {
    return [...this.entries.values()].filter((e) => e.visible).map((e) => this.peer(e));
  }

  private send(sock: HubSocket, msg: ServerMessage) {
    try {
      sock.send(JSON.stringify(msg));
    } catch {
      // closing; its close event cleans up
    }
  }

  /** To every connected (hello done) socket, except `except`. */
  private broadcast(msg: ServerMessage, except?: HubSocket) {
    const text = JSON.stringify(msg);
    for (const conn of this.conns.values()) {
      if (!conn.client || conn.sock === except) continue;
      try {
        conn.sock.send(text);
      } catch {
        // closing
      }
    }
  }
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** One hub per vault. */
export class PresenceHubs {
  private readonly hubs: Map<string, PresenceHub>;

  constructor(vaults: readonly { name: string; tokens: readonly string[] }[], now?: () => number) {
    this.hubs = new Map(vaults.map((v) => [v.name, new PresenceHub(v.tokens, now)]));
  }

  get(vault: string): PresenceHub | null {
    return this.hubs.get(vault) ?? null;
  }

  tick(): void {
    for (const hub of this.hubs.values()) hub.tick();
  }
}
