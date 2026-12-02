# Handoff: team Obsidian plugins + relay

Originally written at the end of a planning-only session; **§0 is the live status**
(last updated 2026-11-29, end of the quick-wins + comments session). §1–§6 are the agreed design.
Repo: `~/github/oddsidian` → `github.com/bloccooo/oddsidian` (**public**).
How-to (dev commands, releasing, installer): see [README.md](README.md).

---

## 0. Current status (2026-11-30)

### Built and working
- **Monorepo** (pnpm workspace, TS, one esbuild script for all plugins, prettier,
  typecheck, vitest). CI: `Plugins` workflow (lint + tests + publish a GitHub release
  `<id>-<version>` whenever a plugin's `manifest.json` version is new) and `CI Build`
  (relay Docker image → `ghcr.io/bloccooo/oddsidian-relay:sha-*`).
- **Plugin ids are namespaced `odd-*`.** The manager only ever touches `odd-*` plugins.
- **odd-git-sync** (released, now 0.2.4). Git CLI, always `main`/`origin`.
  - One **Sync** ribbon button = commit all (message prompt only if there are changes,
    prefilled "edits", Enter sends) → fetch → rebase → push. Badge = files not synced,
    purple dot = teammates' changes to get, spins while busy, red on error.
  - Side panel: Sync / Get changes (pull only); sections "Your changes", "Vault
    settings" (hidden dot-files with readable names), "Saved, not pushed yet", "From
    teammates"; per-file **Push** and **Discard** (with confirm).
  - Status bar = **current file's** state (✓ Synced / ● Not synced / ↑ Not pushed /
    ↓ Teammate changes / ! Conflict). No per-page header button (removed: push one
    page via its right-click / tab menu or the sync panel). File explorer highlights unsynced files + folders via a
    generated `<style>` keyed on `data-path` (private DOM attr; fails silently).
  - Safety: refuses without git / git-lfs, off `main`, vault ≠ repo root, half-finished
    rebase (→ "Repair unfinished sync" command), no author name/email (settings, stored
    in localStorage, passed as `-c user.*` to **every** git call, rebases need it).
    `pull` refuses if teammates changed files you're editing (use Sync instead). Real
    conflicts: rebase aborted cleanly, plain-language message, nothing lost.
  - 19 integration tests against real git (bare remote + 2 clones), incl. conflicts,
    discard, repair. Tests force `user.useConfigOnly` to behave like CI Linux.
- **odd-manager** (released, now 0.1.2). Reads `.obsidian/team-plugins.json`, downloads
  pinned versions from the relay, enables them (non-persistent `app.plugins.enablePlugin`),
  disables `odd-*` plugins removed from the lock. Settings: relay URL (data.json,
  committed), team token (localStorage), table with pin/unpin, **Install now**,
  **Update all** (bump lock to latest then install), self-update button.
- **Relay** (Hono, `relay/`): `GET /health`; `GET /api/registry` and
  `GET /api/plugins/:id/:version/:file` behind a bearer team token (`hono/bearer-auth`),
  proxying GitHub releases (read token) with an immutable on-disk cache. Tested in-process.
- **Installer one-liner** (`install.sh`, served from raw GitHub since the repo is
  public): finds the closest `.obsidian`, installs latest odd-manager from GitHub
  releases (no token), adds `vault-template/` files (asks before overwriting; never
  overwrites the lock file / enabled list). `pnpm lint` checks its file list.
- **Vault template** (`vault-template/`): `.gitignore`, `.gitattributes` (LFS),
  `app.json` (link updating, all extensions, attachments → `Media/`), `core-plugins.json`,
  `community-plugins.json`, lock file, manager `data.json` (relay URL).

- **Quick-win plugins + comments (2026-11-29)**: built, tried by the user in Obsidian over
  two feedback rounds, released and pinned in cembro. Current versions (`manifest.json`):

  | Plugin | Version | State |
  |---|---|---|
  | odd-git-sync | 0.2.4 | released, pinned |
  | odd-manager | 0.1.2 | released (committed in cembro) |
  | odd-file-views | 0.2.1 | released, pinned |
  | odd-xlsx | 0.2.0 | released, pinned |
  | odd-explorer | 0.2.1 | released, pinned |
  | odd-gallery | 0.1.1 | released, pinned |
  | odd-file-info | 0.1.1 | released, pinned |
  | odd-comments | 0.1.2 | **not pushed at handoff** (cembro pins 0.1.1); check `git status` / releases |

  The user confirmed working: syntax colouring, dot-files, single vs double click, Figma files,
  gallery selection, quiet properties, file info, xlsx, HTML preview. Each plugin has a
  `README.md` (purpose, how it works, private APIs used) — read those for details.
  - `odd-file-views`: CodeMirror 6 view for code/text files (extension list in settings,
    shared). Colouring = **our own line tokenizer** (`src/code/tokenize.ts`, legacy-modes
    stream parsers from the bundled `@codemirror/streamparser`) emitting `odd-tok-*` CSS
    classes; CodeMirror's `HighlightStyle` did NOT show in Obsidian (version mismatch with
    the CodeMirror Obsidian ships), so don't go back to it. Dot-files/Dockerfile/Makefile by
    name. HTML runner (sandboxed `srcdoc` iframe, `<base>` → folder resource URL, reload on
    save, code ↔ page). `.figma` files (`{name,url}` JSON) with Figma's public embed
    (`figma.com/embed?embed_host=oddsidian&url=…`, no token), loaded only after clicking
    **Load preview**.
  - `odd-xlsx`: SheetJS 0.20.3 (from cdn.sheetjs.com; npm `xlsx` is stale). xlsx/xls/ods +
    CSV/TSV as tables ("Edit as text" → odd-code). Max 5000 rows × 200 cols. No colours.
  - `odd-gallery`: folder → gallery view (current tab, active and navigable), lightbox,
    ```` ```gallery ```` block.
  - `odd-file-info`: right-sidebar tab, auto-selected for non-note files when the sidebar is
    open; previous tab restored when going back to a note.
  - `odd-explorer`: hidden-files eye button (personal; private `vault.onChange` feeds
    dot-files in; `.git`/`.obsidian` shown, only heavy parts hidden by patterns). Paste files
    (Electron clipboard per OS). Page icons (`icon:` frontmatter, emoji picker). Single click
    never leaves Obsidian (no view → odd-code if text, else the `odd-other-file` placeholder);
    double-click → OS default app (not for notes/canvas/code/CSV). "Quiet properties" CSS.
  - `odd-comments`: design in §5. `[💬id]` markers → badges; one JSON per thread in
    `.comments/` (archive + 30-day cleanup). Panel "This page" / "All open" (same cards, the
    latter grouped by file headers); clicking a card jumps to the spot; reply ("Reply…",
    Enter sends), Resolve/Reopen. Header button on every page: selected text / canvas card →
    comment on it; else page with open comments → "💬 N" opens panel; else comment on the
    whole page. Not done: editing/deleting messages, mentions, explorer badges, share-site
    hiding of markers. Canvas parts use private API (guarded).
  - git-sync labels `.comments/` files and says "update comments" in commit messages.

- **odd-images 0.1.0 (built 2026-11-29, user confirmed everything works in Obsidian; release pending)**: drag-to-resize
  + WebP conversion, design in §5. User's answers: skip animated files (no WASM encoder), skip any
  `*.raw.<ext>`, downscale oversized WebP, don't keep originals ("a knowledge base, not an asset
  store: optimise whenever a picture is pasted/dropped"). Paste/drop into a note is intercepted
  (`editor-paste`/`editor-drop`) and saved directly as .webp; other drops (file list, canvas, mixed
  files) are matched by byte size on `vault.create` within 15 s, converted in place, then renamed
  (waits up to 8 s for the linking note/canvas to be saved). Odd Explorer 0.3.1 announces its
  pastes via `announceFilesAdded` (shared). Confirmed by the user: canvas drops (the rename
  updates the canvas node), resize in reading view, paste/drop into notes.

- **odd-table 0.1.0 (built 2026-11-29, not yet tried in Obsidian)**: `.table` files, design in §5 +
  the user's answers: view state (sort/filter/group/widths) **in the file, shared**; **one view** per
  table; text cells allow **bold/italic** + links; a **long text** type (one ellipsed line, click →
  floating textarea); **tags = multi-select with per-column options and colours** (Notion-like,
  optional "one tag per row"); embedding `![[x.table]]` in notes **later**. Format: one JSON object
  per line (header, one line per column, one per row with stable ids, a view line); see the plugin
  README. Own sort/filter/group code (no TanStack: tiny data, easier to test). Undo/redo stack in
  the view. Rewrites links in all `.table` files on rename.
  **0.1.1 (first feedback round)**: row-number column (drag handle on hover), Enter = cell below /
  Tab = next cell, **+** adds a Text column at once, the column's type icon opens a compact panel
  (name, type, tag pills: `,`/`;` adds, double-click renames, × deletes with confirm, dot = colour)
  instead of a modal, ⋯ on header hover, confirm before "one tag per row" drops tags, popovers
  stay inside the window, group line fix, **cell comments** via odd-comments 0.1.4 (`cell` anchor;
  plugins talk through `pluginMethod`/`callPlugins` in `shared/`).

- **odd-edits 0.1.0 (built 2026-11-29, not yet tried in Obsidian)** + **odd-file-views 0.2.3**:
  `/` block menu, `@` file picker (link follows the vault's link settings), floating toolbar on
  selected text (heading, bold, italic, strike, code, highlight colour, text colour, link,
  footnote, callout, Insert menu). Colour syntax chosen by the user: `==red:words==` (highlight)
  and `==red-text:words==` (text colour), 9 colours, rendered in the editor and reading view.
  "Figma block" = `![[x.figma]]`, which File Views 0.2.3 now renders in notes as a card + Load
  preview via the private `app.embedRegistry` (guarded). User tried 0.1.0: mostly working.
  0.1.1 after feedback: text colour no longer shows a highlight (Obsidian's highlight CSS was
  more specific); one **Colour** button opens a swatch popup (Text row + Highlight row);
  **Image** in the `/` menu; a single **Callout** (`> [!note]`, title written by hand) whose
  colour and icon are picked from a palette button on the rendered callout, stored as callout
  metadata `> [!note|red rocket]`; the Insert button is gone and the first button is
  **Turn into** (text, H1–3, lists, checkbox, quote, callout, code block; rule in the README:
  whole quote/callout/code block if inside one, strip old markers, headings/lists per line,
  containers around all lines).

- **Pinned Obsidian version: 1.15.1** (`TESTED_OBSIDIAN_VERSION` in `shared/`). Odd Manager's
  settings show it at the top and warn when the running Obsidian differs. Bump it only after
  re-testing the plugins (several use private APIs) on the new version.

- **odd-identity 0.1.0 (built 2026-11-29, not yet tried in Obsidian)**: team profiles, one file per
  person `.people/<id>.json` (name, initial, colour, email, GitHub account; id = name slug + 4 chars,
  never changes). "Which one is me" per device (local storage). Warning ribbon button while unset →
  "Who are you?" (pick an existing profile = second computer, or create; prefilled from the old
  comments / git-sync names). Other plugins use `@oddsidian/shared/identity` (`identityApi`,
  `personDisplay`, `renderAvatar`, `oddIdentityChanged()` callback), no hard dependency.
  **odd-comments 0.1.5**: messages store `authorId` next to `author` (resolved: `byId`), panel shows a
  coloured initial badge and the profile's current name; without Odd Identity, the old name prompt.
  **odd-git-sync 0.2.6**: name/email from the profile when it has an email; `.people/` labelled
  "Team profile", commit message "update team profiles". Next: **presence** (§5) uses these profiles.

- **Odd Share + share site v1 + relay settings (built 2026-11-30, not yet tried; local test steps
  in [todo.md](todo.md))**. User: "localhost docker relay first", the real deploy waits until
  the v1 of the suite is done.
  - **Odd Manager 0.2.0**: _Relay_ section with a **"Use relay features"** toggle (committed),
    relay URL, **vault name** (committed, must match the relay's vault list), team token
    (local), **Check** button (`GET /api/vaults/:vault`). Public `oddRelay()` →
    `relayConnection(app)` in `shared/obsidian`; `oddRelayChanged()` callback. Old data.json
    with only `relayUrl` → toggle on. **Toggle off → plugins download straight from GitHub
    releases** (public repo; `registryFromTags`/`githubAssetUrl` in `shared/registry`); the vault
    template now ships with it off.
  - **odd-git-sync 0.2.7**: public `oddPushFiles(paths, message)` (no prompt; waits if busy),
    calls `oddPushed()` on every plugin after any push; `.shares/` labelled "Share", commit
    message "update shares".
  - **odd-share 0.1.0** (`plugins/share/`, README there): `.shares/<slug>.json`, Share… menus
    (file, folder, multi-select, command), Shares panel, header globe, explorer globe, push +
    publish on every change, rename follow, site name setting.
  - **Share site v1** (`relay/src/site/`): `/<vault>/s/<slug>-<token>/…`, everything from the
    relay's clone (`git ls-files` per commit), same 404 page for anything not reachable,
    listed vs embedded-only files, notes via `shared/src/markdown.ts` (markdown-it 15),
    images/PDF/video/audio/text/other, folders (+ folder note, picture grid), sidebar tree,
    downloads + byte ranges. No scripts; strict CSP; raw SVG/HTML/text served sandboxed;
    symlinks refused; `Referrer-Policy: no-referrer` (the token is in the URL).
  - **odd-share 0.1.1** (user feedback 2026-12-02): no relay status in the panel (moved to Odd
    Share settings), "Nothing shared yet.", share button on every page header (share-2 → solid
    accent cloud once shared → opens the panel and flashes the share; same cloud in the
    explorer), one share dialog (name, content, access, temporary + valid until; Settings adds
    "New link"), panel ⋯ = Settings / Delete only, no manual Publish (automatic after pushes).
  - Not done (SHARE-SITE.md phase 4 leftovers): zip downloads, render cache, code highlighting.

### Lessons / conventions (learned the hard way, keep following them)
- **Settings tabs: every text in a `Setting` row** (`setName`/`setDesc`, fragments for code
  samples), never free `createDiv`/`<p>` text: the user finds it misaligned.
- **Plain-language UI** for non-technical teammates; short labels ("Reply…", "Resolve").
- **Personal data** (names, tokens, show-hidden toggle) → localStorage via `loadLocal`
  (`@oddsidian/shared/obsidian`); `data.json` is committed and shared with the team.
- **Sidebar tabs: use `singleLeaf(app, type)`** (`shared/src/obsidian.ts`). It finds the tab
  by saved view state (deferred/reloading tabs included) and closes duplicates. Plain
  `getLeavesOfType` + `getRightLeaf` created duplicate/ghost tabs after plugin updates.
- **`FileView.canAcceptExtension` must be narrow.** Obsidian keeps a tab's view when it
  accepts the next file; the explorer placeholder returning `true` trapped videos/code/CSV.
- **esbuild externals** = only what Obsidian ships (see `scripts/build-plugins.mjs`);
  everything else (legacy-modes, streamparser…) is bundled.
- Private APIs are always guarded and listed in each plugin README.
- Release flow: bump `manifest.json` version → user commits + pushes (CI releases) → cembro:
  Odd Manager → **Update all** → user pushes cembro. The agent never commits or pushes.
- Before handing back: `pnpm format && pnpm lint && pnpm test && pnpm build-plugins`.

### Team vault
- **"cembro"**, local `~/oddsidian/cembro`, remote on our **Gitea**:
  `https://git.blocco.studio/bloccooo/cembro.git` (NOT GitHub; LFS works there).
  Set up with the installer; odd-manager installs odd-git-sync from the relay.

### Decisions made during the build session
- **Settings sharing:** everything in `.obsidian/` is shared **except** personal taste:
  `appearance.json`, `hotkeys.json`, `themes/`, `bookmarks.json` (+ the always-ignored
  `workspace*.json`, `graph.json`). User likes everyone "living in the same space";
  per-setting overrides can be added later via the manager (team file merged into the
  live config) if ever needed.
- **No plugin drift:** user dislikes people running plugins only they see. Proposed (not
  built): third-party community plugins pinned in the same lock file and installed by
  the manager; anything unlisted gets disabled. First candidate: `image-converter`.
- **Infra:** deploys to the existing blocco k3s cluster via the **blocco-infra** repo
  (not a separate oddsidian-infra repo). Host `oddsidian.blocco.studio` (A record →
  195.15.196.34). Secrets in envi (tag `oddsidian`, "Blocco Vault"): `GITHUB_TOKEN`
  (fine-grained PAT of the org's dedicated GitHub account, Contents read-only on
  `oddsidian`), `TEAM_TOKEN` (`openssl rand -hex 32`).
- **Relay token caveat:** since the repo and releases are public, the team token protects
  nothing for the registry. Option: let the manager download straight from GitHub
  releases and keep the relay for share site + presence (where auth matters).

### Not done / next
0. **Odd Share (2026-11-30)**: have the user try it (todo.md), fix feedback, then share-site
   phases 4 leftovers → 5 → 6. Then **presence** (P0 is done).
   Previously: **presence**, the user's pick (2026-11-29). Plan, protocol, roadmap
   (P0–P4) and **open questions to ask first** in [PRESENCE.md](PRESENCE.md). Starts with P0
   (vault name + relay connection shared through Odd Manager), which Odd Share also needs.
   First, have the user try **odd-identity 0.1.0** (+ comments 0.1.5, git-sync 0.2.6) in cembro:
   presence shows people through those profiles.
1. **Deploy the relay**: steps in [todo.md](todo.md) ("Deploy"). blocco-infra manifests are
   written but **uncommitted** (relay, ingress, vaults ConfigMap, per-vault secrets, PVC).
   Presence and the share site are only useful to teammates once this is done.
2. **Share site**: [SHARE-SITE.md](SHARE-SITE.md); phases 1–2 coded (multi-vault relay, vault
   pull pipeline), to try locally per todo.md; phase 3 (Odd Share) after presence unless the
   user says otherwise.
3. **git-sync conflict resolution UI** (§3): md line merge (`@codemirror/merge`),
   canvas semantic merge by node/edge id, per-file current/incoming for others.
4. Manager: third-party plugins in the lock file (see "No plugin drift").
5. **Released / tried** (user, 2026-11-29): odd-images, odd-explorer, odd-comments released;
   odd-edits and odd-table tried. Check they're pinned in cembro. Later: odd-table
   `![[x.table]]` embeds; odd-images WASM encoder for animated GIFs.
6. **Odd Explorer: hide more ribbon icons** (user, 2026-11-29). Like the Canvas "Create new
   canvas" icon (hidden via the shared `hideCanvasRibbon` setting, `plugins/explorer/src/tidy/controller.ts`,
   private `workspace.leftRibbon.items`, ids like `canvas:…`), add options to hide the
   **Command palette** and **Quick switcher** icons of the left ribbon. Check their item ids in
   the running Obsidian (probably `command-palette:…` / `switcher:…`); add a settings row each.
7. **Odd File Views: SVG support** (user, 2026-11-30). Today `.svg` is only in the code
   file list (`plugins/file-views/src/code/languages.ts`, shown as XML text). Wanted: see the
   picture, with a switch to the code like the HTML runner (picture ↔ code, reload on save).
   Show it safely: as an `<img>` (scripts in the SVG don't run), not inlined into the page.
   Check how this fits with Obsidian's own SVG image view and Odd Explorer's single-click rules.
8. **New backlog picked by the user (2026-11-29)**, designs in §5: soft lock (part of presence,
   see PRESENCE.md), **odd-doctor** (checks + broken links, all in its settings tab), git-sync
   **big file warning**, **odd-activity** (recap of what happened), **mentions** in comments
   (ribbon icon while you have unchecked mentions). Other brainstormed ideas (page
   history/restore, tasks, board view, templates, chat notifications, 3D/audio viewers…) were
   **not** picked for now.

---

## 1. Goal and context

- A small game-dev team wants **Obsidian as its collaborative knowledge base**.
- Obsidian lacks several things they need, so they will **extend it heavily with their
  own plugins**, largely vibe-coded with Claude.
- They wanted a feasibility check before committing. Conclusion: **feasible**. Most
  items are simple or medium plugin work, comments and tables are design-heavy, and
  sync was the big open question (decision: git, see §3).
- The user likes things **tidy and modular**: plugin sources must NOT live in the vault.
- **Mobile is not a priority.** Desktop-only features are fine; on mobile just show
  "works only on desktop". No need to make fiddly features work on mobile.

---

## 2. Architecture decisions

### Monorepo (this folder) = all internal plugins + the relay
```
plugins/manager/      # the only plugin committed into the vault
plugins/git-sync/     # first real plugin
plugins/...           # later: grouped by area (file types, collaboration, editor…)
relay/                # Node service + Dockerfile
shared/               # shared TS types/helpers (registry format, presence protocol…)
.github/workflows/    # CI: build plugins, publish release assets + registry.json
```
- TypeScript, esbuild, one shared build. Any npm library can be bundled (React/Svelte,
  SheetJS, CodeMirror packages, WASM…).
- Prefer **several plugins grouped by area** over one giant plugin, so one bug doesn't
  take everything down. Shared code lives in `shared/`.
- Dev workflow: build into a local test vault's `.obsidian/plugins/<id>/` and use the
  community "Hot Reload" plugin.

### How Obsidian plugins work (reference)
- A plugin is a folder `.obsidian/plugins/<id>/` with `manifest.json`, `main.js` and an
  optional `styles.css`. `.obsidian/community-plugins.json` lists the enabled plugins.
- Each user must turn off **Restricted mode** once and reload Obsidian.
- Desktop gives full Node.js + Electron APIs (`fs`, `child_process`, `shell.openPath`).
  **No Node on mobile.**
- Obsidian ignores dot-folders (never shows or indexes them).
- The API is decent but partly undocumented. Some features (file-explorer badges for
  presence) need private APIs/DOM poking and **may break on Obsidian updates**. Mitigation:
  the team pins one Obsidian version (Settings → turn off automatic updates).
- **Security:** plugin code runs with full access to every teammate's machine. Pushing a
  plugin = pushing an executable to everyone. OK for a trusted team; restrict who can
  publish or bump versions.
- Desktop web engine = **Chromium** (Electron). Mobile = WKWebView (iOS) / Android WebView.

### Manager plugin (distribution of our own plugins)
- The only plugin committed into the vault.
- Reads a committed lock file **`.obsidian/team-plugins.json`** that pins versions, e.g.
  `{"git-sync": "1.4.0", "tables": "0.9.2"}`.
- On startup, downloads missing or outdated plugins, writes them into
  `.obsidian/plugins/<id>/`, and enables/reloads them.
- "Update all" button: bumps the lock file → everyone gets the update on their next pull.
- **Downloaded plugin folders are gitignored.** Versions stay identical for everyone
  because the lock file is versioned.
- Artifact source: CI release assets + `registry.json`. **Preferably served by the relay**
  so teammates need no GitHub token (alternative: per-user GitHub token in settings,
  if the repo is private).
- Why not BRAT (an existing tool): it expects one plugin per repo and has no team version
  pinning.

### Relay = ONE deployable (Docker Compose) for all web services
- Plugin registry and artifact downloads (for the manager).
- Git webhook → `git pull` → share site (see §4).
- Presence WebSocket (see backlog: presence).
- Shared auth for all of the above (use an established auth library; don't hand-roll).

### Vault configuration
Obsidian settings live in the vault under `.obsidian/`, **one file per setting group**.
They can be shared **per file, not per individual setting**.

| File | Commit? |
|---|---|
| `app.json` (editor, files & links, link updating, detect all extensions) | ✅ |
| `core-plugins.json`, `community-plugins.json` | ✅ |
| `team-plugins.json` (our lock file) | ✅ |
| `plugins/odd-manager/` | ✅ |
| `plugins/<our-other-plugins>/` (downloaded) | ❌ gitignore |
| `plugins/<id>/data.json` | ✅ unless it holds tokens or personal data |
| `snippets/` | ✅ (shared snippets handy) |
| `hotkeys.json`, `appearance.json`, `themes/`, `bookmarks.json` | ❌ personal (decided 2026-11-29) |
| `workspace.json`, `workspace-mobile.json`, `graph.json` | ❌ always ignore |

- Make sure **"Automatically update internal links"** and **"Detect all file extensions"**
  are on, and commit `app.json` so the whole team has them.
- Possible later: a `team-settings.json` that the manager merges into `app.json` on
  startup (team-wide settings enforced, the rest personal). Not needed now.
- Vault needs a good `.gitignore` and `.gitattributes` with **Git LFS** for binaries
  (psd, png, jpg, fbx, wav, mp4, mov, xlsx…).

---

## 3. Sync decision: git (FIRST PLUGIN: git-sync)

### Why git
- The user tried putting the vault in **Infomaniak kDrive** and got many sync conflicts.
  Cause: file-sync clients (kDrive/Dropbox/OneDrive) have no merge logic, and Obsidian
  saves often and rewrites `workspace.json` constantly.
- A "simple bucket" (S3/WebDAV + e.g. Remotely Save) has the same problem: last write
  wins, crude conflict handling.
- Alternatives considered:
  - **Obsidian Sync** (official): good md merging and version history, but paid and has
    no API (hard to publish from).
  - **Self-hosted LiveSync** (CouchDB): good, but the data lives in CouchDB, so publishing
    is harder.
  - **Relay** (CRDT real-time plugin): excellent live co-editing.
- Git wins on history, blame and rollback, and makes publishing trivial (webhook → pull).
- The user is **still slightly on the fence** but agreed git is probably right. Git is
  wrong only if people often type in the same note at the same moment. Relay can be
  layered on top later for live md co-editing. The git-sync plugin is the test: about a
  week of use will show whether git suits the team.

### git-sync requirements (from the user)
- **Always on `main`.** No branches, nothing complicated. Target users include
  non-technical teammates.
- **Global "sync" button**: fetch + `pull --rebase`.
- **Global push button**: commit all + pull --rebase first + push.
- **Per-page push button**: commit only the current file + pull --rebase + push.
- **Commit message prefilled with "edits"**, quickly editable, **Enter sends**.
- **Side view**: indicator of uncommitted files with a count (list of changed files).
- **Merge conflicts**: a small view to **accept current/incoming per file or per line**,
  for md and canvas.
  - md: line-level merge view (`@codemirror/merge`).
  - canvas: `.canvas` is JSON (the JSON Canvas spec). **Don't merge line by line**;
    merge semantically by node/edge id (keep both sides' new nodes; ask only when the
    same node or edge changed on both sides). The per-file accept current/incoming
    option still applies.
  - Other/binary files: per-file current/incoming only.
- **Never leave the repo half-rebased**: abort cleanly on failure and explain in plain
  language what happened.
- **Refuse to sync if `git lfs` isn't installed** (otherwise someone commits LFS pointer
  files instead of assets, which is painful to clean up). Also check that git exists.
- Use the **git CLI** (desktop only). Reference/inspiration: the existing "Obsidian Git"
  community plugin (could fork, but a slimmer custom plugin is the current plan).

---

## 4. Share site (in the relay)

**Superseded by [SHARE-SITE.md](SHARE-SITE.md)** (agreed design + phased roadmap, 2026-11-29):
one relay for several vaults (`/<vault>/s/<slug>-<token>/`), `.shares/<slug>.json` bundles
managed by a new `odd-share` plugin, render on request from a full clone pulled on Gitea
webhook / Publish now, email magic-link access in a later phase.

---

## 5. Backlog (agreed, after git-sync)

Rough effort: easy = days, medium = 1-2 weeks, design-heavy = multi-week.
✅ = built (the original wording is kept as the design record; §0 and the plugin READMEs
describe what was actually built, which sometimes differs, e.g. Figma uses the public embed
with no token, and hidden files are a show/hide toggle for dot-files).

✅ **xlsx preview** (easy). Existing plugins are ugly and try to do too much. Wanted:
read-only, sane decent UI, **copyable text**, plus a button to open the original in the
OS default app (`app.openWithDefaultApp`). SheetJS. Exact Excel formatting (merged cells,
colours) is a nice-to-have.

✅ **Code file viewer/editor** (easy). For code-like files (`.ts`, `.js`, `.py`, `.json`,
`.gd`, `.cs`, `.shader`…): CodeMirror 6 view with basic highlighting, line numbers,
multi-cursor, small conveniences. **No formatting, linting or language servers.**

**All files in the explorer**: already native ("Detect all file extensions"; unsupported
files already open with the OS app on a single click). Renaming extensions from the
explorer is **not crucial; maybe later**.

✅ **"Technical files" toggle** in the explorer. Dot-files (`.gitignore`, `.gitattributes`,
`.comments/`) are already hidden by Obsidian. The toggle would hide/show other technical
files (configurable patterns). Later.

✅ **Figma links as files** (easy). A `.figma` file (small JSON holding the URL and a name)
that appears in the explorer. Its view mainly shows the name and an open link; optionally
an embed preview (needs a Figma login inside Obsidian, medium) or a thumbnail via the
Figma API with a token (safer).

✅ **HTML runner** (easy). The user vibe-codes self-contained HTML sketches; they should open
as a page inside Obsidian (Chromium). Use a sandboxed iframe with no Node access.
Relative assets can be resolved via Obsidian resource paths if needed later.

✅ **Comments** (design-heavy). The user's design:
- Can comment on a whole file, a section of an md, or a section/node of a canvas.
- **Explicit marker in the file, footnote-style**, that links to a comment thread. Use our
  own readable syntax, e.g. `[💬c7f3a]`, **not real footnote syntax** `[^id]` (Obsidian
  would render it as a broken footnote). The plugin renders it as a clickable badge.
- **One file per thread** in `.comments/` (agreed instead of one global file, to avoid
  git conflicts). The thread stores the target file path for redundancy (updated on
  rename events), plus author/date messages.
- Canvas: marker inside a text node; for image/file nodes, store the node id.
  Non-md files: the thread stores just the path.
- Comments must be **clearly indicated** when a file is open (gutter markers/highlights,
  badge in the file header).
- Threads can be **replied to** and **resolved**. Resolved threads move to
  `.comments/archive/` and are **deleted automatically once older than a month** (check
  on startup).
- A **button/view listing all open (unresolved) comments**, with jump-to-file.
- Purpose: notes to collaborators that get dealt with and then disappear.

**Table files `.table`** (design-heavy, the biggest UI job, desktop-only OK).
**Not Bases**: Bases organises other notes; this is a standalone small table of text and
links with convenient UI.
- A plain-text file like md/canvas, rendered as a nice table. Never large data.
- Column types: text (with links), togglable checkbox, tags (single and multi select),
  date.
- Duplicate rows, drag-reorder rows/columns, resize columns. **All persisted.**
- Sort, filter, group. **All persisted.**
- Mergeable format: column schema at the top, one line per row with stable row ids, view
  state (sort/filter/group/widths) stored separately.
- **Must rewrite links on rename itself**: Obsidian doesn't update links inside custom
  file types (the same applies to comments).
- Likely TanStack Table plus custom cell editors.

✅ **Block-style editing → plugin `odd-edits` ("Odd Edits")** (easy/medium; built, see §0).
- Typing `/` in md opens a popup of md block types to insert (headings, lists, checkbox,
  quote, code, table, callouts, divider, gallery…) via `EditorSuggest`.
- A floating toolbar appears when text is selected, offering common md edits: bold,
  italic, make heading, add footnote, make callout, highlight with colour, text colour,
  link, plus inserting blocks (Figma block, gallery block, and so on).
  "Figma block" = the preview of a `.figma` link file as defined by Odd File Views, embedded
  with `![[x.figma]]` (File Views renders it in notes).
- **`@` file picker**: typing `@` at the start of a word opens a fuzzy file picker
  (`EditorSuggest`); picking a file replaces `@query` with a link to it. Obsidian already
  does this natively with `[[`, but `@` is quicker and more familiar to non-technical users.
  Build the link with `app.fileManager.generateMarkdownLink` so it follows the vault's
  link settings (wikilink vs md, shortest path). Don't trigger inside emails/code
  (`name@domain`, inline code, code blocks).
- **Text colour** via a markdown syntax extension that **stays readable raw** (e.g.
  `==red:text==`). Rendered in the editor's live preview and in reading view. The user
  accepts that it won't render outside Obsidian (except on our share site).
- **Admonitions/banners = native Obsidian callouts** (`> [!warning]`), offered in the menu.

✅ **Paste files into the explorer** (medium, nice-to-have, not critical). Copy a file in the
OS, paste into the explorer → copied into that vault folder. Needs OS-specific clipboard
reading (macOS `public.file-url` / `NSFilenamesPboardType`, Windows `FileNameW`). Drag &
drop from the OS already works natively.

✅ **Emoji iconizer** (easy). A button next to the title of the open document opens an emoji
picker. Originally the user wanted the emoji inserted as the first glyph of the title, but
since the title IS the filename (renaming → link rewrites and git churn), we agreed on an
**`icon:` frontmatter property** that is displayed (title area, probably the explorer too).

✅ **Image gallery** (easy).
- Clicking an image folder (or a command) opens a gallery view: quick scrolling, click an
  image to inspect it.
- In md, a **code block** renders the folder as an image grid (agreed over the
  `![[folder|gallery]]` link syntax, which is fiddly):
  ````
  ```gallery
  Art/Concepts
  ```
  ````
- **Start without a thumbnail cache**; add one later if large concept art is slow.

✅ **Images: resize + WebP** (built as `odd-images`, answers in §0; medium; requested 2026-11-29, after the quick-win round).
Probably its own plugin `odd-images` rather than part of the gallery (the gallery browses;
this edits notes and image files, and the encoder is a heavy dependency).
- **Drag a corner to resize** an image embedded in an md page (live preview and reading
  view). On release, write the width into the link: `![[a.png|400]]`, `![alt|400](a.png)`.
  Width only, so the aspect ratio stays. Live preview: edit through the editor (undo works);
  reading view: `vault.process` on the note. Obsidian already understands this syntax.
- **Auto-convert to WebP**: downscale to a max long side, a bit of compression, **keep
  transparency and animation** (GIF / APNG / animated WebP). Files named `*.raw.jpg` are
  left alone (probably any `*.raw.<ext>`: to confirm).
  - Replace in place so links follow: write the WebP bytes into the original file, then
    `fileManager.renameFile(file, "….webp")`; Obsidian rewrites every link to it.
  - Settings (shared): max long side (e.g. 2560 px), quality (e.g. 80), on/off. Skip when the
    result isn't smaller; never touch SVG.
  - **Only convert images this person adds** (paste/drop in a note, our explorer paste, an
    explicit "Convert images in this folder" command). NOT on every vault `create` event:
    a git pull creates files too, and each teammate would re-encode the others' images.
  - Encoder: canvas `toBlob("image/webp")` is free but drops animation. For animation, a
    WASM encoder (e.g. wasm-vips, or ffmpeg.wasm; several MB) or a system binary. To decide:
    canvas for still images first, WASM only for animated files?
  - Open questions: keep the original somewhere (git history already has it)? Convert files
    that are already WebP but too big (downscale only)?

✅ **File info panel** (easy). When a binary/non-md file is opened or selected, automatically
select an Info tab in the right sidebar (if the sidebar is open): size, created, modified,
image resolution, video duration, and so on.

**Presence / activity** (medium-high). Via the relay WebSocket, each Obsidian broadcasts
which pages are open, whether the user is **active (interacted in the last 2 minutes)**,
and dirty/unsaved edits. Other clients show a **coloured icon + letter** next to files in
the explorer. Explorer decoration uses private DOM, so it's fragile across updates.
Uses Odd Identity profiles (colour + initial). **Full plan: [PRESENCE.md](PRESENCE.md).**
- **Soft lock** (picked 2026-11-29): git can't merge two people typing in the same note, so
  prevent it instead. When you open a page that a teammate has open **with unsaved/unsynced
  edits** (or is actively typing in), show a banner "Ada is editing this page" before you
  type. A warning, not a real lock: you can still edit. To decide: also warn on first
  keystroke, and whether "has unsynced changes to this file" (from their git status) counts
  even after they closed it.

**Odd Doctor `odd-doctor`** (easy/medium; picked 2026-11-29). A health check for the vault and
this computer. **Everything lives in its settings tab** (no ribbon button, no side panel: don't
clutter the main UI); the only main-UI trace is a notice on startup when something important
is wrong, pointing to the settings tab. Each check = one `Setting` row: ✓ / ⚠ / ✗, a
plain-language explanation and a **Fix** button when it can fix it.
- Checks: git and git-lfs installed; vault = repo root, on `main`, no half-finished rebase;
  Restricted mode off; Obsidian version = `TESTED_OBSIDIAN_VERSION`; Odd Identity profile set;
  relay URL reachable + team token valid; Odd plugins match the lock file; required `app.json`
  settings on (link updating, all extensions).
- **Broken links**: scan notes, canvases, `.table` files and comment threads for links to files
  that don't exist; list them (file → missing target, click opens the spot). Maybe later:
  orphan files, unused images.
- "Run checks" button at the top; checks that call git or the network run only then (and once
  on startup, quietly).

**Big file warning in git-sync** (easy; picked 2026-11-29). Before committing, look at the size
of new/changed files. Above a threshold (shared setting, e.g. 100 MB) ask: "Big file: X is
350 MB. Everyone will have to download it. Push anyway / Leave it out (keep it unsynced)".
Optionally a hard cap. Keeps LFS storage and clone times under control.

**Odd Activity `odd-activity`** (medium; picked 2026-11-29). A recap of what happened in the
vault, newest first, grouped by day and person ("Ada · today: edited Combat.md, added 12
pictures in Art/Concepts, commented on Level 2"). Event types: edits / new / deleted / renamed
files (from git history pulled by git-sync), comments (new threads, replies, resolved),
publishing (share created/changed, from `.shares/` + relay status), settings changes
(`.obsidian/` files, team-plugins lock bumps = "plugins updated"), team profile changes.
- Mostly built from `git log --name-status` (no relay needed), authors mapped to Odd Identity
  profiles; comments read from `.comments/` for richer text.
- "Since you last looked" marker (last seen commit per device, localStorage) and maybe a
  badge. Click an item → open the file (later: its diff).
- To decide: side panel vs. a full tab, how far back, collapsing many small commits.

**Mentions in comments** (medium; picked 2026-11-29, part of odd-comments). `@` in a comment
reply picks a teammate (Odd Identity); stored as the person's id in the message
(`mentions: [id]`), shown as a coloured name pill.
- A mention is **open for you** until you **reply in that thread** or **check it** (a ✓ on the
  mention). Checking can be undone (uncheck). Stored in the thread JSON (`checkedBy: [id]` per
  message), so it syncs to your other computers. Resolving the thread clears its mentions.
- **Left ribbon icon "@" with a count, shown only while you have open mentions** (in unresolved
  threads). Click → comments panel filtered to "For you".

**Video**: already native (mp4, webm, mov H.264…; the "missing" case was just a hidden
file). Unsupported codecs (ProRes, some HEVC) fall back to the OS default app. No work.

---

## 6. Suggested order
1. ✅ Monorepo skeleton + shared build + CI.
2. **git-sync** (the core; it validates the git choice). ✅ except the conflict UI.
3. ✅ Manager plugin + lock file (+ one-liner installer).
4. Relay skeleton (registry endpoint first, then webhook/share, then presence).
   ✅ registry, runs locally; not deployed yet.
5. ✅ Quick wins: file info, html runner, code viewer, xlsx, gallery, figma, iconizer,
   hidden files, paste files (released, tried by the user).
6. Images plugin: drag-to-resize embeds, auto WebP conversion.
7. ✅ Block editing / colour syntax (`odd-edits`, built, not yet tried in Obsidian).
8. ✅ Comments (built early, released). Then tables.
