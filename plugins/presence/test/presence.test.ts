import { type Peer, type PresenceState, summarize } from "@oddsidian/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Activity } from "../src/activity";
import { PresenceConnection, type SocketLike, statusText } from "../src/connection";
import { bannerText, firstChangeText, joinNames, personStatuses, presenceDecorations, warningKey } from "../src/model";

const whoIs = (id: string) => ({
  name: id.charAt(0).toUpperCase() + id.slice(1),
  initial: id[0]!.toUpperCase(),
  color: "#123456"
});
const state = (s: Partial<PresenceState> = {}): PresenceState => ({ viewing: [], active: true, dirty: [], ...s });
const peer = (client: string, person: string, s: PresenceState, online = true): Peer => ({
  client,
  person,
  online,
  state: s,
  seen: "2026-12-02T10:00:00Z"
});

describe("what's shown", () => {
  const summary = summarize(
    [
      peer("clientada001", "ada", state({ viewing: ["Lore/a.md"], dirty: ["Lore/a.md"] })),
      peer("clientbo0001", "bo", state({ active: false, dirty: ["x.md"] }), false)
    ],
    { client: "clientme0001", me: "me", seeYourself: false, localDirty: ["Lore/a.md"] }
  );

  it("draws avatars, dots and the conflict sign in the file list", () => {
    const d = presenceDecorations(summary, whoIs);
    expect(d.badges.get("Lore/a.md")).toEqual([
      expect.objectContaining({ key: "person:ada", kind: "avatar", text: "A", dot: true, faded: false, rollup: true }),
      expect.objectContaining({ key: "conflict", kind: "icon", rollup: true })
    ]);
    expect(d.badges.get("x.md")).toEqual([
      expect.objectContaining({ key: "person:bo", faded: true, dot: true, tooltip: "Bo: offline, unsynced changes" })
    ]);
    expect(presenceDecorations(null, whoIs).badges.size).toBe(0);
  });

  it("lists people for the people button", () => {
    expect(personStatuses(summary.people)).toEqual([
      { person: "ada", self: false, status: "active", detail: "a · 1 file not synced", file: "Lore/a.md" },
      { person: "bo", self: false, status: "offline", detail: "1 file not synced", file: "x.md" }
    ]);
  });

  it("words the warnings", () => {
    expect(joinNames(["Ada", "Bo", "Cy"])).toBe("Ada, Bo and Cy");
    expect(bannerText(["ada"], "me", whoIs)).toBe(
      "Ada has changes to this note that aren't synced yet. If you change it too, one of you will have to redo their changes."
    );
    expect(bannerText(["me"], "me", whoIs)).toMatch(/^Your other computer has changes/);
    expect(bannerText(["ada", "bo"], "me", whoIs)).toMatch(/^Ada and Bo have changes/);
    expect(firstChangeText("Lore/Combat.md", ["ada"], "me", whoIs)).toBe(
      "Careful: Ada also has unsynced changes to “Combat”. If you both change it, one of you will have to redo " +
        "their changes. Ask Ada to sync first."
    );
    expect(warningKey("a.md", ["bo", "ada"])).toBe(warningKey("a.md", ["ada", "bo"]));
  });
});

describe("activity", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("goes idle after the window and comes back on input", () => {
    const changes: boolean[] = [];
    const a = new Activity(
      () => 5,
      (v) => changes.push(v),
      () => Date.now()
    );
    expect(a.active).toBe(true);
    vi.advanceTimersByTime(4 * 60_000);
    a.poke();
    vi.advanceTimersByTime(4 * 60_000);
    expect(a.active).toBe(true);
    expect(changes).toEqual([]);
    vi.advanceTimersByTime(60_000 + 100);
    expect(a.active).toBe(false);
    expect(changes).toEqual([false]);
    a.poke();
    expect(changes).toEqual([false, true]);
    a.destroy();
  });
});

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closed: number | null = null;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code = 1000) {
    this.closed = code;
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop(code = 1006, reason = "") {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

describe("connection", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const target = {
    url: "http://localhost:8787",
    vault: "cembro",
    token: "secret",
    client: "clientme0001",
    person: "me",
    visible: true
  };

  function setup() {
    const sockets: FakeSocket[] = [];
    let changes = 0;
    const c = new PresenceConnection({
      initialState: state({ viewing: ["a.md"] }),
      onChange: () => changes++,
      socket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      }
    });
    return { c, sockets, changes: () => changes };
  }

  it("says hello, tracks peers, sends only changed states", () => {
    const { c, sockets } = setup();
    c.configure(target);
    const ws = sockets[0]!;
    expect(ws.url).toBe("ws://localhost:8787/api/vaults/cembro/presence");
    ws.open();
    expect(ws.sent[0]).toMatchObject({
      t: "hello",
      token: "secret",
      client: "clientme0001",
      state: { viewing: ["a.md"] }
    });
    ws.receive({ t: "welcome", peers: [peer("clientada001", "ada", state())] });
    expect(c.status.kind).toBe("connected");
    expect([...c.peers.keys()]).toEqual(["clientada001"]);
    ws.receive({ t: "gone", client: "clientada001" });
    expect(c.peers.size).toBe(0);

    c.setState(state({ viewing: ["a.md"] }));
    expect(ws.sent).toHaveLength(1);
    c.setState(state({ viewing: ["b.md"] }));
    expect(ws.sent[1]).toMatchObject({ t: "state", state: { viewing: ["b.md"] } });

    vi.advanceTimersByTime(25_000);
    expect(ws.sent.at(-1)).toEqual({ t: "ping" });
  });

  it("reconnects with growing delays and explains why", () => {
    const { c, sockets } = setup();
    c.configure(target);
    sockets[0]!.drop();
    expect(c.status.kind).toBe("waiting");
    expect(statusText(c.status)).toMatch(/Can't reach the relay/);
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.drop();
    vi.advanceTimersByTime(1500);
    expect(sockets).toHaveLength(2); // 2 s the second time
    vi.advanceTimersByTime(600);
    expect(sockets).toHaveLength(3);
    // Window focus: try right away.
    sockets[2]!.drop();
    c.nudge();
    expect(sockets).toHaveLength(4);
  });

  it("stops retrying when the relay refuses the token, until the settings change", () => {
    const { c, sockets } = setup();
    c.configure(target);
    sockets[0]!.drop(4401);
    expect(c.status.kind).toBe("off");
    expect(statusText(c.status)).toMatch(/refused the team token/);
    vi.advanceTimersByTime(120_000);
    c.nudge();
    expect(sockets).toHaveLength(1);
    c.configure({ ...target, token: "fixed" });
    expect(sockets).toHaveLength(2);
  });

  it("gives up on a connection the relay never accepts, then retries", () => {
    const { c, sockets } = setup();
    c.configure(target);
    vi.advanceTimersByTime(14_000);
    expect(c.status.kind).toBe("connecting");
    vi.advanceTimersByTime(1000);
    expect(sockets[0]!.closed).toBe(4000);
    expect(c.status.kind).toBe("waiting");
    expect(statusText(c.status)).toMatch(/didn't answer/);
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    // A connection that opens in time isn't cut off.
    sockets[1]!.open();
    sockets[1]!.receive({ t: "welcome", peers: [] });
    vi.advanceTimersByTime(20_000);
    expect(sockets[1]!.closed).toBeNull();
    expect(c.status.kind).toBe("connected");
  });

  it("starts over when the relay goes silent, and pauses when another window takes over", () => {
    const { c, sockets } = setup();
    c.configure(target);
    const ws = sockets[0]!;
    ws.open();
    ws.receive({ t: "welcome", peers: [] });
    vi.advanceTimersByTime(75_000);
    expect(ws.closed).toBe(4000);
    expect(c.status.kind).toBe("waiting");
    vi.advanceTimersByTime(1000);
    const ws2 = sockets[1]!;
    ws2.open();
    ws2.drop(4409);
    expect(c.status.kind).toBe("paused");
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(2);
    // Back to this window: take over again.
    c.nudge();
    expect(sockets).toHaveLength(3);
  });

  it("goes offline with a reason, and doesn't reconnect for the same target", () => {
    const { c, sockets } = setup();
    c.configure(null, "Relay off.");
    expect(statusText(c.status)).toBe("Relay off.");
    c.configure(target);
    c.configure({ ...target });
    expect(sockets).toHaveLength(1);
    c.configure({ ...target, visible: false });
    expect(sockets).toHaveLength(2);
    expect(sockets[0]!.closed).toBe(1000);
  });
});
