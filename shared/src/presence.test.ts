import { describe, expect, it } from "vitest";
import { type ExplorerBadge, mergeDecorations, parentFolders } from "./explorer-badges";
import {
  type Peer,
  PRESENCE_LIMITS,
  parseClientMessage,
  parseServerMessage,
  parseState,
  presenceUrl,
  sameState,
  summarize
} from "./presence";

const state = (s: Partial<{ viewing: string[]; active: boolean; dirty: string[] }> = {}) => ({
  viewing: [],
  active: true,
  dirty: [],
  ...s
});

describe("presence protocol", () => {
  it("builds the WebSocket URL", () => {
    expect(presenceUrl("https://relay.x", "cembro")).toBe("wss://relay.x/api/vaults/cembro/presence");
    expect(presenceUrl("http://localhost:8787", "cembro")).toBe("ws://localhost:8787/api/vaults/cembro/presence");
  });

  it("validates states (dedupes and sorts paths)", () => {
    expect(parseState({ viewing: ["b.md", "a.md", "a.md"], active: false, dirty: [] })).toEqual({
      viewing: ["a.md", "b.md"],
      active: false,
      dirty: []
    });
    expect(parseState({ viewing: [1], active: true, dirty: [] })).toBeNull();
    expect(parseState({ viewing: [""], active: true, dirty: [] })).toBeNull();
    expect(parseState({ viewing: [], dirty: [] })).toBeNull();
    const many = Array.from({ length: PRESENCE_LIMITS.viewing + 1 }, (_, i) => `${i}.md`);
    expect(parseState({ viewing: many, active: true, dirty: [] })).toBeNull();
  });

  it("parses client messages", () => {
    const hello = {
      t: "hello",
      v: 1,
      token: "x",
      client: "abcdefgh12",
      person: "ada-k3f9",
      visible: true,
      state: state()
    };
    expect(parseClientMessage(JSON.stringify(hello))).toEqual(hello);
    expect(parseClientMessage(JSON.stringify({ ...hello, client: "short" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ ...hello, person: "Not An Id" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "ping" }))).toEqual({ t: "ping" });
    expect(parseClientMessage("not json")).toBeNull();
    expect(parseClientMessage("[]")).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: "nope" }))).toBeNull();
    expect(parseClientMessage(" ".repeat(PRESENCE_LIMITS.messageBytes + 1))).toBeNull();
  });

  it("parses server messages, dropping bad peers", () => {
    const peer: Peer = { client: "abcdefgh12", person: "ada-k3f9", online: true, state: state(), seen: "2026" };
    expect(parseServerMessage(JSON.stringify({ t: "welcome", peers: [peer, { client: 1 }] }))).toEqual({
      t: "welcome",
      peers: [peer]
    });
    expect(parseServerMessage(JSON.stringify({ t: "gone", client: "abcdefgh12" }))).toEqual({
      t: "gone",
      client: "abcdefgh12"
    });
    expect(parseServerMessage(JSON.stringify({ t: "peer", peer: { ...peer, online: "yes" } }))).toBeNull();
  });

  it("compares states", () => {
    expect(sameState(state({ viewing: ["a"] }), state({ viewing: ["a"] }))).toBe(true);
    expect(sameState(state({ viewing: ["a"] }), state({ viewing: ["b"] }))).toBe(false);
    expect(sameState(state({ active: true }), state({ active: false }))).toBe(false);
  });
});

describe("summarize", () => {
  const me = "me-aaaa";
  const mine = "clientmine01";
  const peer = (client: string, person: string, s: ReturnType<typeof state>, online = true, seen = "2026-12-02") => ({
    client,
    person,
    online,
    state: s,
    seen
  });

  it("hides this computer unless 'see yourself'", () => {
    const peers = [peer(mine, me, state({ viewing: ["a.md"] }))];
    const hidden = summarize(peers, { client: mine, me, seeYourself: false, localDirty: [] });
    expect(hidden.people).toEqual([]);
    expect(hidden.files.size).toBe(0);
    const shown = summarize(peers, { client: mine, me, seeYourself: true, localDirty: [] });
    expect(shown.people[0]).toMatchObject({ person: me, self: true, active: true, viewing: ["a.md"] });
    expect(shown.files.get("a.md")).toEqual([{ person: me, self: true, viewing: true, dirty: false, offline: false }]);
  });

  it("only shows viewing while active, dirty always", () => {
    const peers = [peer("clientada01", "ada", state({ active: false, viewing: ["a.md"], dirty: ["b.md"] }))];
    const s = summarize(peers, { client: mine, me, seeYourself: false, localDirty: [] });
    expect(s.files.has("a.md")).toBe(false);
    expect(s.files.get("b.md")).toEqual([{ person: "ada", self: false, viewing: false, dirty: true, offline: false }]);
    expect(s.people[0]).toMatchObject({ online: true, active: false });
  });

  it("merges a person's computers and marks offline-only dirty files", () => {
    const peers = [
      peer("clientada01", "ada", state({ viewing: ["a.md"], dirty: ["a.md"] })),
      peer("clientada02", "ada", state({ active: false, dirty: ["a.md", "c.md"] }), false)
    ];
    const s = summarize(peers, { client: mine, me, seeYourself: false, localDirty: [] });
    expect(s.people).toHaveLength(1);
    expect(s.people[0]).toMatchObject({ dirty: ["a.md", "c.md"], offlineDirty: ["c.md"] });
    expect(s.files.get("a.md")?.[0]).toMatchObject({ viewing: true, dirty: true, offline: false });
    expect(s.files.get("c.md")?.[0]).toMatchObject({ viewing: false, dirty: true, offline: true });
    // Two computers have a.md unsynced: a conflict even if it's the same person.
    expect([...s.conflicts]).toEqual(["a.md"]);
  });

  it("counts this computer's own unsynced files for conflicts, never for warnings", () => {
    const peers = [
      peer(mine, me, state({ dirty: ["x.md"] })),
      peer("clientada01", "ada", state({ dirty: ["x.md", "y.md"] }))
    ];
    const s = summarize(peers, { client: mine, me, seeYourself: true, localDirty: ["x.md"] });
    expect([...s.conflicts]).toEqual(["x.md"]);
    expect(s.othersDirty.get("x.md")).toEqual(["ada"]);
    expect(s.othersDirty.get("y.md")).toEqual(["ada"]);
    expect(s.othersDirty.has("z.md")).toBe(false);
  });

  it("sorts active, then idle, then offline", () => {
    const peers = [
      peer("clientoff001", "zed", state({ dirty: ["a"] }), false),
      peer("clientidle01", "bo", state({ active: false })),
      peer("clientact001", "cy", state())
    ];
    const s = summarize(peers, { client: mine, me, seeYourself: false, localDirty: [] });
    expect(s.people.map((p) => p.person)).toEqual(["cy", "bo", "zed"]);
  });
});

describe("explorer badges", () => {
  const avatar = (key: string, extra: Partial<ExplorerBadge> = {}): ExplorerBadge => ({
    key,
    kind: "avatar",
    text: key[0]!.toUpperCase(),
    rollup: true,
    ...extra
  });

  it("lists parent folders", () => {
    expect(parentFolders("a/b/c.md")).toEqual(["a", "a/b"]);
    expect(parentFolders("c.md")).toEqual([]);
  });

  it("orders sources and rolls badges up to folders, once per key", () => {
    const merged = mergeDecorations([
      {
        order: 30,
        badges: new Map([
          ["A/x.md", [avatar("ada", { faded: true })]],
          ["A/B/y.md", [avatar("ada", { dot: true }), avatar("bo")]]
        ])
      },
      {
        order: 10,
        badges: new Map([["A/x.md", [{ key: "git", kind: "text", text: "M", rollup: true }]]]),
        nameColors: new Map([["A/x.md", "orange"]])
      }
    ]);
    expect(merged.own.get("A/x.md")?.map((b) => b.key)).toEqual(["git", "ada"]);
    expect(merged.rollup.get("A")?.map((b) => b.key)).toEqual(["git", "ada", "bo"]);
    // Ada is faded in one file, not in the other, with a dot: the strongest version wins.
    expect(merged.rollup.get("A")?.[1]).toMatchObject({ key: "ada", faded: false, dot: true });
    expect(merged.rollup.get("A/B")?.map((b) => b.key)).toEqual(["ada", "bo"]);
    expect(merged.nameColors.get("A/x.md")).toBe("orange");
  });

  it("doesn't roll up badges that don't ask for it", () => {
    const merged = mergeDecorations([
      { order: 20, badges: new Map([["A/x.md", [{ key: "share", kind: "icon", icon: "cloud" }]]]) }
    ]);
    expect(merged.rollup.size).toBe(0);
  });
});

describe("explorer badges: folder version", () => {
  it("shows the rollup badge given instead of the file's", () => {
    const dot: ExplorerBadge = { key: "git", kind: "text", text: "●" };
    const merged = mergeDecorations([
      {
        order: 10,
        badges: new Map([
          ["A/x.md", [{ key: "git-x", kind: "text", text: "M", rollup: dot }]],
          ["A/y.md", [{ key: "git-y", kind: "text", text: "A", rollup: dot }]]
        ])
      }
    ]);
    expect(merged.rollup.get("A")).toEqual([dot]);
  });
});
