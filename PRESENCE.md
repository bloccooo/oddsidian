# Presence + soft lock: design + roadmap

Written 2026-11-29 from HANDOFF §3 ("Presence / activity", "Soft lock"), on top of
**Odd Identity** (built) and the **multi-vault relay** of [SHARE-SITE.md](SHARE-SITE.md) §1
(phases 1–2 coded). Nothing of this is built yet. Phase checkboxes track progress.
Open questions for the user are in §6: settle them at the start of the session.

---

## 1. What it does (user's wording, HANDOFF §3)

- Every Obsidian tells the others, through the relay, **which pages it has open**, whether its
  person is **active (interacted in the last 2 minutes)**, and which files have **edits not
  synced yet**.
- Others see a **coloured badge with the person's initial** (Odd Identity profile) next to those
  files in the file explorer, and on the open page.
- **Soft lock**: git can't merge two people typing in the same note, so warn instead. Opening a
  page a teammate is editing (open + unsynced edits, or typing right now) shows a banner
  "Ada is editing this page". A warning, not a lock: you can still type.

## 2. Pieces and where they live

| Piece                            | Where                                                          |
| -------------------------------- | -------------------------------------------------------------- |
| Relay connection settings (P0)   | Odd Manager (already owns relay URL + token) + `shared/`       |
| Presence hub (in-memory, no DB)  | `relay/src/presence.ts`, route `/:vault/ws` (already reserved) |
| Message types + pure state logic | `shared/src/presence.ts` (tested, used by relay and plugin)    |
| Plugin `odd-presence`            | `plugins/presence/` ("Odd Presence")                           |
| Unsynced files                   | Odd Git Sync exposes a public method (new)                     |
| Who is who                       | Odd Identity: `identityApi(app).me()/people()`, `renderAvatar` |

### P0. One place for "which relay, which vault, which token" (also needed by Odd Share)

Today Odd Manager has the relay URL (committed `data.json`) and the token (localStorage
`odd-manager:token`), but **no plugin knows the vault's name** (`cembro`) the relay routes need.
SHARE-SITE.md doesn't say where Odd Share gets it either. Proposal:

- Add `vault` (e.g. `"cembro"`, validated with `isValidVaultName` from `shared/src/vaults.ts`)
  to Odd Manager's committed `data.json`, next to `relayUrl`, with a settings row.
- Odd Manager exposes `oddRelay(): { url, vault, token } | null` (via `pluginMethod`), and
  `shared/src/obsidian.ts` gets a `relayConnection(app)` helper. Odd Presence and Odd Share
  both use it: one token field, typed once.
- The token is the **per-vault token** (`VAULT_CEMBRO_TOKEN`), which also opens the registry.

### Relay: presence hub

- `GET /:vault/ws` upgrades to a WebSocket (`@hono/node-ws` with `@hono/node-server`; check it
  supports the pinned hono 4.13 / node-server 2.x, else plain `ws` on the server's `upgrade`).
- **Auth in the first message, not the URL** (browser/Electron WebSockets can't send an
  `Authorization` header, and URLs end up in logs): the client sends `hello` with the vault
  token within 5 s, else the relay closes the socket. Token check = `tokenMatches` from
  `relay/src/auth.ts` against that vault's tokens. Unknown vault → close.
- State is **memory only**, per vault: `client id → { person, state, lastSeen }`. Nothing on
  disk; a relay restart just makes everyone reconnect and resend.
- On every state change, broadcast to the vault's other clients. Ping every 25 s; a client
  silent for 60 s is dropped and announced as gone.
- **One replica only** (memory state). The deployment already is one replica (RWO PVC).
  Traefik passes WebSockets through without extra config.
- Limits: message ≤ 64 KB, ≤ 200 open paths per client, ≤ ~50 clients per vault. Never trust
  paths for anything (they're only echoed to teammates with the same token).

### Protocol (JSON, `shared/src/presence.ts`)

```ts
// client → relay
{ t: "hello", token, client, person }   // client = random id per Obsidian window; person = Odd Identity id
{ t: "state", state: PresenceState }   // full state each time (small), sent on change, debounced ~1 s
// relay → client
{ t: "welcome", peers: Peer[] }         // everyone already connected in this vault
{ t: "peer", peer: Peer }               // someone's new state (or someone joined)
{ t: "gone", client }                   // someone left / timed out

interface PresenceState {
  open: string[];        // vault paths of every open tab (any file type)
  focused: string | null; // the active tab's file
  active: boolean;       // input in the last 2 minutes (window focus + key/mouse)
  typing: string | null; // file edited in the last ~15 s
  unsynced: string[];    // files with changes not synced yet (from Odd Git Sync)
}
interface Peer { client: string; person: string; state: PresenceState; since: string }
```

- The relay only knows **profile ids**; names/colours come from `.people/` on each client.
  (Later, the relay could check ids against `.people/` in its vault clone.)
- One person on two computers = two clients, shown as **one** badge (merged by person id).
- Your own other computer is shown too (it's still "you editing elsewhere": soft lock applies).

### Plugin `odd-presence`

- **Connection**: connects when the relay connection (P0) and an Odd Identity profile are
  set; reconnects with backoff (1 s → 60 s) and on window focus / network back. No profile →
  stays offline and relies on Odd Identity's ribbon warning. Errors are quiet (status bar
  only): presence is a nice-to-have, never a blocker.
- **What it sends**: open tabs (`workspace.iterateAllLeaves` → files), focused file, activity
  (DOM keydown/mousedown/scroll on the window, 2 min), typing (`editor-change` + canvas/table
  saves → path, 15 s), unsynced files (Odd Git Sync, below). Debounced, only when changed.
- **Who's here** (status bar item): stacked avatars of online teammates, inactive ones faded;
  click → small list "Ada · Combat.md · active" / "Bo · idle 12 min", click a line → open
  that file.
- **On the page**: avatars of teammates who have this file open, in the page header (next to
  Odd Comments' button), tooltip "Ada is editing" / "Bo has it open".
- **File explorer**: small coloured initial badges after the file name of files teammates
  have open (focused or typing = full colour, just open = faded). Private DOM
  (`.nav-file-title[data-path]`): inject spans, re-apply on layout changes with a
  MutationObserver, guarded, listed in the README. (Odd Explorer's icons use `::before` CSS;
  CSS alone can't draw several coloured chips, hence DOM.) Folders: no badges in v1 (decide).
- **Soft lock banner**: when the focused file is, for a teammate (other client), in
  `typing`, or in `open` **and** `unsynced`: a banner at the top of the page
  "Ada is editing this page. If you both change it, one of you will have to redo their
  edits. [Ask Ada to sync] [Edit anyway]" (exact text to agree). "Edit anyway" hides it for
  this file until the situation changes. Also for canvas and `.table` files.
- Settings tab (rows only): connection status, "Show me to teammates" (see §6), explanation.

### Odd Git Sync addition

- Public method `oddUnsyncedFiles(): string[]` (local changes + committed-not-pushed, i.e.
  `localUnsynced(state)` keys in `plugins/git-sync/src/file-state.ts`) and a
  `callPlugins(app, "oddSyncStateChanged")` after each refresh, so presence resends quickly.
- Useful later for the soft lock's "Ask Ada to sync" (a nudge message through the same socket).

## 3. Testing

- Hub logic as a pure class with fake sockets (join, state, timeout, auth failure, vault
  isolation, limits) in `relay/` tests; protocol parse/validate + merge-by-person +
  "is someone editing this file" in `shared/` tests; plugin pure parts (activity window,
  diffing) in the plugin's tests.
- Claude's sandbox can't bind ports or run the relay/Obsidian: the real WebSocket upgrade is
  tried by the user: `pnpm dev-relay` + two Obsidian windows on **two clones** of cembro
  (the second one cloned into a scratch folder, its relay URL set to `http://localhost:8787`),
  each with a different Odd Identity profile.
- Real use needs the relay **deployed** (todo.md "Deploy") and teammates on the per-vault token.

## 4. Roadmap

- [x] **P0: relay connection settings** (built 2026-11-30 with Odd Share: Odd Manager 0.2.0 →
      Relay section with a "Use relay features" toggle; `oddRelayChanged()` callback). `vault` in Odd Manager's `data.json` + settings row,
      `oddRelay()` API, `relayConnection(app)` helper in `shared/`. (Unblocks Odd Share too.)
- [ ] **P1: relay hub.** `shared/src/presence.ts` (types, validation, merge helpers, tests),
      `relay/src/presence.ts` hub + `/:vault/ws` route, first-message auth, ping/timeout,
      limits, tests.
- [ ] **P2: odd-presence basics.** Connection + reconnect, state sending, "who's here" status
      bar, page header avatars. Odd Git Sync `oddUnsyncedFiles()` + change callback (bump
      git-sync).
- [ ] **P3: file explorer badges.**
- [ ] **P4: soft lock banner.**
- Later: relay validates person ids against `.people/`; "Ask Ada to sync" nudge; offline
  teammates' unsynced files (would need the relay to remember them: decide if worth it);
  Odd Activity (HANDOFF §3) is separate and needs no relay.

## 5. Order relative to the share site

Both need P0. todo.md's "Next for Claude" is share-site phase 3 (Odd Share); the user said on
2026-11-29 to focus on **presence** next. Suggested: P0 → presence P1–P4 → share phase 3,
unless the user says otherwise. Presence is only useful to teammates once the relay is deployed,
which is also on the share-site path (todo.md "Deploy").

## 6. Open questions (ask the user first)

1. **Soft lock trigger**: banner when opening the page only, or also a one-time notice on your
   first keystroke if a teammate is editing it? (Suggested: both.)
2. **Unsynced but closed**: does "Ada has unsynced changes to this file" count after she closed
   it? It's the real git-conflict risk. (Suggested: yes, while she's online; when she's offline
   we can't know without the relay storing it.)
3. **Privacy**: everyone sees which pages everyone has open. Add a "Show me to teammates"
   toggle (off = you see others, they don't see you), or no toggle in v1?
4. **Where badges show**: explorer + page header + status bar list (all three suggested).
   Folders too (a dot on the folder when someone's inside)?
5. **Idle**: after 2 minutes without input, fade the badge (suggested) or hide it?
