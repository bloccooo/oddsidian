# Presence + soft lock: design + roadmap

First written 2026-11-29; decisions settled with the user on 2026-12-02 (§6). Builds on
**Odd Identity**, **Odd Manager's relay connection** (P0) and the multi-vault relay.

---

## 1. What it does

- Every Obsidian tells the others, through the relay, **which files are on screen**, whether its
  person is **active**, and which files have **changes not synced yet** ("dirty").
- Others see the person's **avatar** (Odd Identity initial + colour) next to those files in the
  file list, next to the page title, and in the people button at the bottom of the left ribbon.
- **Soft lock**: git can't merge two people editing the same note, so warn instead (banner +
  notice). A warning, never a lock.

## 2. Tracking rule

| Signal  | Meaning                                                                                                                                                                                                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| viewing | Files **on screen**: the shown tab of every tab group (splits, popouts). Not background tabs.                                                                                                                                                 |
| active  | Real input (key, click, scroll, touch) in the last **N minutes**: team setting, default 5.                                                                                                                                                    |
| dirty   | Files with changes not synced: not committed, or committed but not pushed (Odd Git Sync). Obsidian saves ~2 s after typing and Git Sync re-checks ~1 s after a save, so typing shows up as dirty within seconds: no separate "typing" signal. |

- A **viewing** badge shows only while the person is online **and** active.
- A **dirty** badge shows while online, and also **after they go offline** (the relay remembers
  each computer's last dirty list, §3), faded with "offline" in the tooltip.
- Conflicts are between **computers** (git clones), not people: "2 people have it dirty" means
  2 computers, this one included (two laptops of the same person conflict too).

## 3. Relay: presence hub (`relay/src/presence.ts`)

- `GET /api/vaults/:vault/presence` upgrades to a WebSocket (`upgradeWebSocket` of
  `@hono/node-server` + `ws`).
- **Auth in the first message** (browsers can't set headers on WebSockets): `hello` with the
  vault token within 5 s, else close `4401`. Unknown vault = wrong token (no probing).
- Memory only, per vault: `client → { person, visible, state, online, seen }`. A client id is
  stable per device + vault (local storage), so a reconnect replaces its old entry.
- **Offline memory**: when a client disconnects with dirty files, its entry stays as
  `online: false` for 7 days, until it reconnects (replaced) or reports nothing dirty.
  Lost on relay restart (accepted for v1).
- Liveness: the client sends `ping` every 25 s, the relay answers `pong`; a client silent for
  70 s is dropped (→ offline entry or gone). The client reconnects if it hears nothing for 70 s.
- **"Show me to teammates" off** → `visible: false`: the relay never tells anyone about that
  client (it still receives the others).
- Limits: message ≤ 64 KB, ≤ 50 viewing paths, ≤ 1000 dirty paths, path ≤ 1024 chars, ≤ 100
  clients per vault. Paths are only echoed to holders of the same token, never used.
- One replica only (memory state); the deployment already is one.

### Protocol (`shared/src/presence.ts`, pure + tested)

```ts
// client → relay
{ t: "hello", v: 1, token, client, person, visible, state }
{ t: "state", state }   // full state on change, debounced
{ t: "ping" }
// relay → client
{ t: "welcome", peers: Peer[] }   // every visible client, this one included, online or not
{ t: "peer", peer }               // a client's new state (joined, changed, went offline)
{ t: "gone", client }             // forgotten (left with nothing dirty, hidden, expired)
{ t: "pong" }
{ t: "error", message }           // then close

interface PresenceState { viewing: string[]; active: boolean; dirty: string[] }
interface Peer { client: string; person: string; online: boolean; state: PresenceState; seen: string }
```

## 4. Pieces

| Piece                              | Where                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------- |
| Protocol, validation, file summary | `shared/src/presence.ts`                                                               |
| Hub + route                        | `relay/src/presence.ts`, `relay/src/app.ts`                                            |
| **File list badges for everyone**  | **Odd Explorer** (only plugin touching the file list), `shared/src/explorer-badges.ts` |
| People button (bottom of ribbon)   | **Odd Identity** draws it, Odd Explorer places it, Odd Presence feeds it               |
| Unsynced files                     | Odd Git Sync `oddUnsyncedFiles()` + `oddSyncStateChanged` callback                     |
| Plugin `odd-presence`              | connection, tracking, page title avatars, warnings, settings                           |

### Odd Explorer: file list badges (coordinated)

Odd Explorer is the only plugin touching the file list's DOM. Other plugins publish:

- `oddExplorerBadges(): ExplorerDecorations` = `{ order, badges: Map<path, ExplorerBadge[]>, nameColors? }`
  (`ExplorerBadge` = text, Lucide icon or avatar; colour, tooltip, faded, dot, `rollup`).
- and call `callPlugins(app, "oddExplorerBadgesChanged")` when they change. Odd Explorer then
  asks every plugin again (pull: load order and reloads don't matter).
- Odd Explorer draws one `.odd-badges` span at the end of each row, sources sorted by `order`
  (git 10 → share 20 → presence 30), re-applied when the list re-renders (MutationObserver).
- **Collapsed folders** show the `rollup` badges of everything inside, merged by badge `key`
  (Ada inside a collapsed `Lore/` → Ada's avatar on `Lore/`). Expanded folders show nothing
  extra (changed for Git Sync's ●: it used to show on expanded folders too).
- Without Odd Explorer: no badges in the file list; everything else works.

### Odd Identity: people button

- One button at the **bottom of the left ribbon** (above the vault/help/settings icons). Odd
  Explorer owns the left bar: Odd Identity publishes `oddRibbonItems()` and calls
  `oddRibbonChanged()` (`shared/src/ribbon.ts`); Odd Explorer puts it in the private
  `.side-dock-settings` (guarded). Fallback when `oddRibbonHost()` is false: normal ribbon icon at the top.
- No profile → the warning icon (as before, now at the bottom). Profile → your avatar.
  Odd Presence present and teammates online → stacked avatars (you first, max 4 + "+N"),
  idle faded, offline-with-unsynced greyed with a dot.
- Click → menu: one line per teammate from Odd Presence ("Ada · active · Combat.md", click →
  open the file), "Edit my profile", "Presence settings".
- API: Odd Presence answers `oddPresencePeople(): PersonStatus[]` and calls
  `callPlugins(app, "oddPresenceChanged")`; Odd Identity redraws.

### Odd Presence

- Connects when relay features are set up (Odd Manager) and there's an Odd Identity profile;
  reconnects with backoff 1 s → 60 s, on window focus, and on `oddRelayChanged` /
  `oddIdentityChanged`. Quiet errors (shown in its settings only).
- **Page title**: avatars after the file name in the view header (private DOM
  `.view-header-title-container`, guarded) + warning icon on conflicts.
- **Banner** (between the view header and the page) when another computer has the file dirty:
  "Ada has changes to this page that aren't synced yet. If you change it too, one of you will
  have to redo their changes." [Got it] hides it for that file until the set of people changes.
- **Notice on your first change** to such a file when the banner isn't showing (dismissed, or
  it appeared after you started).
- **Warning icon** (file list, page title) when 2+ computers have the file dirty.
- Settings (rows only): connection status, "Show me to teammates" (personal, default on),
  "See yourself" (personal, default off: shows this computer like a teammate in badges and the
  people button; warnings still need another computer), "Active for" minutes (team, committed
  `data.json`), who's online, how it works.

## 5. Testing

- Pure: protocol validation, file summary, hub (fake sockets: auth, timeout, hidden, offline
  memory, limits, vault isolation), explorer badge merging/rollup.
- The user tries the real thing: `pnpm dev-relay`, cembro with relay URL
  `http://localhost:8787`, "See yourself" on. Warnings: a second clone of cembro in a scratch
  folder, opened as another vault, with another profile.

## 6. Decisions (2026-12-02)

1. Offline teammates' dirty files: the relay remembers them (memory only, 7 days).
2. People button at the bottom of the left ribbon, owned by Odd Identity, fed by Odd Presence.
3. Collapsed folders get badges (rollup), via Odd Explorer.
4. "Show me to teammates" toggle: yes.
5. Banner when opening + notice on first change when the banner isn't showing.
6. No dedicated panel; the settings page lists who's online.
7. Activity window: team setting, default 5 minutes.
8. Every plugin publishing file list info does it through Odd Explorer; missing plugin → nothing shown.

## 7. Roadmap

- [x] P0: relay connection settings (Odd Manager 0.2.0).
- [x] E: Odd Explorer badge API; Git Sync + Share moved onto it.
- [x] P1: protocol + relay hub.
- [x] P2: Odd Presence (connection, tracking, settings, page title); Git Sync hook; Identity people button.
- [x] P3: presence badges in the file list.
- [x] P4: banner, first-change notice, conflict icon.
- Later: relay checks person ids against `.people/`; "Ask Ada to sync" nudge; persist offline
  memory across relay restarts.
