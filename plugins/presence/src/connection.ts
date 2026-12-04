// The WebSocket to the relay's presence hub: hello, state updates, ping, reconnect with backoff.
// No Obsidian imports: tests pass a fake WebSocket.

import {
  PRESENCE_CLOSE,
  PRESENCE_LIMITS,
  PRESENCE_PROTOCOL,
  type Peer,
  type PresenceState,
  parseServerMessage,
  presenceUrl,
  sameState
} from "@oddsidian/shared";

/** The part of the browser WebSocket we use. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface Target {
  url: string;
  vault: string;
  token: string;
  client: string;
  person: string;
  visible: boolean;
}

export type Status =
  | { kind: "off"; why: string }
  | { kind: "connecting" }
  | { kind: "connected" }
  | { kind: "waiting"; why: string; retryAt: number }
  /** Another window of this computer took over; this one comes back on focus or Reconnect. */
  | { kind: "paused"; why: string };

const OPEN = 1;
const MAX_BACKOFF_MS = 60_000;
/** How long the relay may take to accept the connection. */
const CONNECT_TIMEOUT_MS = 15_000;

export class PresenceConnection {
  readonly peers = new Map<string, Peer>();
  status: Status = { kind: "off", why: "Not started." };
  private target: Target | null = null;
  private state: PresenceState;
  private sent: PresenceState | null = null;
  private ws: SocketLike | null = null;
  private failures = 0;
  private heard = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly opts: {
      /** Peers or status changed. */
      onChange: () => void;
      initialState: PresenceState;
      socket?: (url: string) => SocketLike;
      now?: () => number;
    }
  ) {
    this.state = opts.initialState;
  }

  private now(): number {
    return (this.opts.now ?? Date.now)();
  }

  /** Connects (or reconnects if anything changed) to `target`; null = stay offline because `why`. */
  configure(target: Target | null, why = "Off.") {
    const same = target && this.target && JSON.stringify(target) === JSON.stringify(this.target);
    if (same && this.status.kind !== "off") return;
    this.target = target;
    this.failures = 0;
    this.drop();
    if (!target) return this.setStatus({ kind: "off", why });
    this.open();
  }

  /** The window came back / the network is back: retry now instead of waiting. */
  nudge() {
    if (this.status.kind === "waiting" || this.status.kind === "paused") {
      this.clearRetry();
      this.open();
    }
  }

  /** Start over now (the "Reconnect" button). */
  restart() {
    if (!this.target) return;
    this.failures = 0;
    this.drop();
    this.open();
  }

  stop() {
    this.target = null;
    this.drop();
    this.status = { kind: "off", why: "Stopped." };
  }

  setState(state: PresenceState) {
    this.state = state;
    if (this.ws?.readyState === OPEN && this.sent && !sameState(this.sent, state)) {
      this.send({ t: "state", state });
      this.sent = state;
    }
  }

  // ------------------------------------------------------------------ internals

  private open() {
    const target = this.target;
    if (!target) return;
    this.setStatus({ kind: "connecting" });
    let ws: SocketLike;
    try {
      const url = presenceUrl(target.url, target.vault);
      ws = this.opts.socket ? this.opts.socket(url) : (new WebSocket(url) as unknown as SocketLike);
    } catch (e) {
      return this.retry(`Can't reach the relay (${e instanceof Error ? e.message : String(e)}).`);
    }
    this.ws = ws;
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (this.ws !== ws) return;
      // The relay never accepted the connection (unreachable host, stuck proxy): give up and retry.
      this.ws = null;
      try {
        ws.close(4000, "timeout");
      } catch {
        // never opened
      }
      this.retry("The relay didn't answer.");
    }, CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.clearConnectTimer();
      this.heard = this.now();
      this.send({
        t: "hello",
        v: PRESENCE_PROTOCOL,
        token: target.token,
        client: target.client,
        person: target.person,
        visible: target.visible,
        state: this.state
      });
      this.sent = this.state;
      this.pingTimer = setInterval(() => this.ping(), PRESENCE_LIMITS.pingMs);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws || typeof ev.data !== "string") return;
      this.heard = this.now();
      this.receive(ev.data);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearConnectTimer();
      this.clearPing();
      this.clearPeers();
      if (ev.code === PRESENCE_CLOSE.replaced) {
        return this.setStatus({ kind: "paused", why: "Presence moved to another Obsidian window." });
      }
      if (ev.code === PRESENCE_CLOSE.unauthorized) {
        // Retrying won't help: wait for new relay settings (Odd Manager calls oddRelayChanged).
        return this.setStatus({ kind: "off", why: closeReason(ev.code, ev.reason) });
      }
      this.retry(closeReason(ev.code, ev.reason));
    };
    ws.onerror = () => {
      // onclose follows with the details.
    };
  }

  private receive(text: string) {
    const msg = parseServerMessage(text);
    if (!msg) return;
    switch (msg.t) {
      case "welcome":
        this.failures = 0;
        this.peers.clear();
        for (const p of msg.peers) this.peers.set(p.client, p);
        // The state may have changed while saying hello.
        if (this.sent && !sameState(this.sent, this.state)) this.setState(this.state);
        return this.setStatus({ kind: "connected" });
      case "peer":
        this.peers.set(msg.peer.client, msg.peer);
        return this.opts.onChange();
      case "gone":
        if (this.peers.delete(msg.client)) this.opts.onChange();
        return;
      case "error":
        console.warn("[odd-presence] relay:", msg.message);
        return;
      case "pong":
        return;
    }
  }

  private ping() {
    if (this.now() - this.heard > PRESENCE_LIMITS.silenceMs) {
      // Half-open connection (sleep, network change): start over.
      this.ws?.close(4000, "silent");
      const ws = this.ws;
      if (ws?.onclose) ws.onclose({ code: 4000, reason: "The relay stopped answering." });
      return;
    }
    this.send({ t: "ping" });
  }

  private retry(why: string) {
    this.failures++;
    const delay = Math.min(1000 * 2 ** (this.failures - 1), MAX_BACKOFF_MS);
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
    this.setStatus({ kind: "waiting", why, retryAt: this.now() + delay });
  }

  private send(msg: object) {
    try {
      this.ws?.send(JSON.stringify(msg));
    } catch {
      // closing; onclose handles it
    }
  }

  private drop() {
    this.clearRetry();
    this.clearConnectTimer();
    this.clearPing();
    const ws = this.ws;
    this.ws = null;
    this.sent = null;
    if (ws) {
      try {
        ws.close(1000, "bye");
      } catch {
        // already closed
      }
    }
    this.clearPeers();
  }

  private clearPeers() {
    if (!this.peers.size) return;
    this.peers.clear();
    this.opts.onChange();
  }

  private clearRetry() {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private clearConnectTimer() {
    if (this.connectTimer !== null) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private clearPing() {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private setStatus(s: Status) {
    this.status = s;
    this.opts.onChange();
  }
}

function closeReason(code: number, reason: string): string {
  if (code === PRESENCE_CLOSE.unauthorized) return "The relay refused the team token or vault name (Odd Manager).";
  if (code === PRESENCE_CLOSE.full) return "Too many people connected to the relay.";
  if (code === PRESENCE_CLOSE.badMessage)
    return `The relay didn't understand this version${reason ? ` (${reason})` : ""}.`;
  return reason && reason !== "bye" ? reason : "Can't reach the relay.";
}

/** Plain-language status for settings and tooltips. */
export function statusText(s: Status, now = Date.now()): string {
  switch (s.kind) {
    case "off":
      return s.why;
    case "paused":
      return `${s.why} It comes back when you use this window.`;
    case "connecting":
      return "Connecting…";
    case "connected":
      return "Connected.";
    case "waiting": {
      const secs = Math.max(0, Math.round((s.retryAt - now) / 1000));
      return `${s.why} Trying again${secs > 1 ? ` in ${secs} s` : ""}.`;
    }
  }
}
