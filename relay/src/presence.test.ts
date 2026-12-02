import { PRESENCE_CLOSE, PRESENCE_LIMITS, type ServerMessage } from "@oddsidian/shared";
import { describe, expect, it } from "vitest";
import { type HubSocket, PresenceHub, PresenceHubs } from "./presence";

const TOKEN = "t".repeat(32);

class FakeSocket implements HubSocket {
  sent: ServerMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  send(text: string) {
    this.sent.push(JSON.parse(text) as ServerMessage);
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
  }
  last() {
    return this.sent.at(-1);
  }
}

function setup() {
  let now = 1_000_000;
  const hub = new PresenceHub([TOKEN], () => now);
  const connect = (
    client: string,
    person: string,
    opts: { visible?: boolean; dirty?: string[]; viewing?: string[]; token?: string } = {}
  ) => {
    const sock = new FakeSocket();
    hub.open(sock);
    hub.message(
      sock,
      JSON.stringify({
        t: "hello",
        v: 1,
        token: opts.token ?? TOKEN,
        client,
        person,
        visible: opts.visible ?? true,
        state: { viewing: opts.viewing ?? [], active: true, dirty: opts.dirty ?? [] }
      })
    );
    return sock;
  };
  return { hub, connect, advance: (ms: number) => (now += ms) };
}

describe("presence hub", () => {
  it("rejects a wrong token, a bad message, or no hello", () => {
    const { hub, connect, advance } = setup();
    expect(connect("clientaaaa01", "ada", { token: "nope" }).closed?.code).toBe(PRESENCE_CLOSE.unauthorized);

    const bad = new FakeSocket();
    hub.open(bad);
    hub.message(bad, "{");
    expect(bad.closed?.code).toBe(PRESENCE_CLOSE.badMessage);

    const quiet = new FakeSocket();
    hub.open(quiet);
    advance(PRESENCE_LIMITS.helloMs + 1);
    hub.tick();
    expect(quiet.closed?.code).toBe(PRESENCE_CLOSE.unauthorized);
    expect(hub.stats()).toEqual({ sockets: 0, online: 0, offline: 0 });
  });

  it("welcomes with everyone (itself included) and tells the others", () => {
    const { hub, connect } = setup();
    const ada = connect("clientaaaa01", "ada", { viewing: ["a.md"] });
    expect(ada.last()).toMatchObject({ t: "welcome", peers: [{ client: "clientaaaa01", online: true }] });
    const bo = connect("clientbbbb01", "bo");
    expect(bo.last()).toMatchObject({ t: "welcome" });
    expect((bo.last() as { peers: unknown[] }).peers).toHaveLength(2);
    expect(ada.last()).toMatchObject({ t: "peer", peer: { client: "clientbbbb01", person: "bo" } });

    hub.message(bo, JSON.stringify({ t: "state", state: { viewing: ["b.md"], active: true, dirty: [] } }));
    expect(ada.last()).toMatchObject({ t: "peer", peer: { client: "clientbbbb01", state: { viewing: ["b.md"] } } });
    // Bo gets his own update too ("see yourself").
    expect(bo.last()).toMatchObject({ t: "peer", peer: { client: "clientbbbb01" } });

    // Same state again: nobody is bothered.
    const count = ada.sent.length;
    hub.message(bo, JSON.stringify({ t: "state", state: { viewing: ["b.md"], active: true, dirty: [] } }));
    expect(ada.sent.length).toBe(count);

    hub.message(bo, JSON.stringify({ t: "ping" }));
    expect(bo.last()).toEqual({ t: "pong" });
  });

  it("keeps a disconnected computer's unsynced files until it comes back", () => {
    const { hub, connect, advance } = setup();
    const ada = connect("clientaaaa01", "ada");
    const bo = connect("clientbbbb01", "bo", { dirty: ["x.md"], viewing: ["x.md"] });
    hub.close(bo);
    expect(ada.last()).toMatchObject({
      t: "peer",
      peer: { client: "clientbbbb01", online: false, state: { viewing: [], active: false, dirty: ["x.md"] } }
    });
    expect(hub.stats()).toEqual({ sockets: 1, online: 1, offline: 1 });

    // A newcomer hears about it.
    const cy = connect("clientcccc01", "cy");
    expect((cy.last() as { peers: { client: string }[] }).peers.map((p) => p.client)).toContain("clientbbbb01");

    // Bo comes back: replaced, online again.
    connect("clientbbbb01", "bo");
    expect(ada.last()).toMatchObject({ t: "peer", peer: { client: "clientbbbb01", online: true } });
    expect(hub.stats().offline).toBe(0);

    // A computer leaving with nothing unsynced is just gone; offline entries expire.
    hub.close(cy);
    expect(ada.last()).toEqual({ t: "gone", client: "clientcccc01" });
    const dee = connect("clientdddd01", "dee", { dirty: ["y.md"] });
    hub.close(dee);
    advance(PRESENCE_LIMITS.offlineMs + 1);
    hub.message(ada, JSON.stringify({ t: "ping" }));
    hub.tick();
    expect(ada.sent).toContainEqual({ t: "gone", client: "clientdddd01" });
  });

  it("replaces the old socket of a computer connecting again", () => {
    const { hub, connect } = setup();
    const first = connect("clientaaaa01", "ada");
    const second = connect("clientaaaa01", "ada");
    expect(first.closed?.code).toBe(PRESENCE_CLOSE.replaced);
    expect(second.closed).toBeNull();
    hub.close(first); // late close event of the old socket: no effect
    expect(hub.stats()).toEqual({ sockets: 1, online: 1, offline: 0 });
  });

  it("never tells anyone about a hidden computer", () => {
    const { hub, connect } = setup();
    const ada = connect("clientaaaa01", "ada");
    const hidden = connect("clientbbbb01", "bo", { visible: false, dirty: ["x.md"] });
    expect(ada.last()).toMatchObject({ t: "welcome" }); // nothing new
    expect((hidden.last() as { peers: unknown[] }).peers).toHaveLength(1); // sees Ada
    hub.message(hidden, JSON.stringify({ t: "state", state: { viewing: ["z.md"], active: true, dirty: [] } }));
    hub.close(hidden);
    expect(ada.sent).toHaveLength(1);
    expect(hub.stats()).toEqual({ sockets: 1, online: 1, offline: 0 });
  });

  it("drops silent sockets", () => {
    const { hub, connect, advance } = setup();
    const ada = connect("clientaaaa01", "ada");
    const bo = connect("clientbbbb01", "bo");
    advance(PRESENCE_LIMITS.silenceMs - 1000);
    hub.message(ada, JSON.stringify({ t: "ping" }));
    advance(2000);
    hub.tick();
    expect(bo.closed?.code).toBe(1001);
    expect(ada.closed).toBeNull();
    expect(ada.last()).toEqual({ t: "gone", client: "clientbbbb01" });
  });

  it("keeps vaults apart", () => {
    const hubs = new PresenceHubs([
      { name: "one", tokens: [TOKEN] },
      { name: "two", tokens: ["u".repeat(32)] }
    ]);
    expect(hubs.get("three")).toBeNull();
    const sock = new FakeSocket();
    hubs.get("two")!.open(sock);
    hubs.get("two")!.message(
      sock,
      JSON.stringify({
        t: "hello",
        v: 1,
        token: TOKEN,
        client: "clientaaaa01",
        person: "ada",
        visible: true,
        state: { viewing: [], active: true, dirty: [] }
      })
    );
    expect(sock.closed?.code).toBe(PRESENCE_CLOSE.unauthorized);
  });
});
