# Handoff: team Obsidian plugins + relay

Originally written at the end of a planning-only session; **§0 is the live status**
(updated 2026-11-29 after the first build session). §1–§6 are the agreed design.
Repo: `~/github/oddsidian` → `github.com/bloccooo/oddsidian` (**public**).
How-to (dev commands, releasing, installer): see [README.md](README.md).

---

## 0. Current status (2026-11-29)

### Built and working
- **Monorepo** (pnpm workspace, TS, one esbuild script for all plugins, prettier,
  typecheck, vitest). CI: `Plugins` workflow (lint + tests + publish a GitHub release
  `<id>-<version>` whenever a plugin's `manifest.json` version is new) and `CI Build`
  (relay Docker image → `ghcr.io/bloccooo/oddsidian-relay:sha-*`).
- **Plugin ids are namespaced `odd-*`.** The manager only ever touches `odd-*` plugins.
- **odd-git-sync 0.2.0** (released). Git CLI, always `main`/`origin`.
  - One **Sync** ribbon button = commit all (message prompt only if there are changes,
    prefilled "edits", Enter sends) → fetch → rebase → push. Badge = files not synced,
    purple dot = teammates' changes to get, spins while busy, red on error.
  - Side panel: Sync / Get changes (pull only); sections "Your changes", "Vault
    settings" (hidden dot-files with readable names), "Saved, not pushed yet", "From
    teammates"; per-file **Push** and **Discard** (with confirm).
  - Status bar = **current file's** state (✓ Synced / ● Not synced / ↑ Not pushed /
    ↓ Teammate changes / ! Conflict). "Push page changes" header button, visible only
    when the page has changes. File explorer highlights unsynced files + folders via a
    generated `<style>` keyed on `data-path` (private DOM attr; fails silently).
  - Safety: refuses without git / git-lfs, off `main`, vault ≠ repo root, half-finished
    rebase (→ "Repair unfinished sync" command), no author name/email (settings, stored
    in localStorage, passed as `-c user.*` to **every** git call, rebases need it).
    `pull` refuses if teammates changed files you're editing (use Sync instead). Real
    conflicts: rebase aborted cleanly, plain-language message, nothing lost.
  - 19 integration tests against real git (bare remote + 2 clones), incl. conflicts,
    discard, repair. Tests force `user.useConfigOnly` to behave like CI Linux.
- **odd-manager 0.1.1** (released). Reads `.obsidian/team-plugins.json`, downloads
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

- **Quick wins (2026-11-29, written, NOT yet tried in Obsidian, all 0.1.0, unreleased).**
  Unit tests cover the pure logic only; the in-app behaviour is untested.
  - `odd-file-views`: CodeMirror 6 code/text view (legacy-modes colouring with Obsidian's
    `--code-*` colours, line numbers, multi-cursor, search, fold; extension list in settings,
    shared). HTML runner (sandboxed `srcdoc` iframe without `allow-same-origin`, `<base>` →
    folder resource URL for relative assets, reloads on save, code ↔ page buttons). `.figma`
    files (`{name,url}` JSON), New Figma link (command + folder menu), optional thumbnail via
    personal Figma token (localStorage).
  - `odd-xlsx`: SheetJS 0.20.3 (from cdn.sheetjs.com, the npm `xlsx` is stale), sheet tabs,
    merged cells, column widths, sticky headers, selectable text, copy sheet as TSV, open in
    default app. Max 5000 rows × 200 columns. No colours/fonts (community SheetJS has none).
  - `odd-gallery`: gallery view (folder, include subfolders, size slider), lightbox, folder
    click opens it when ≥3 images and ≥60% of files are images (setting), ```` ```gallery ````
    block (paths, wiki-links, `size:`, `subfolders:`).
  - `odd-file-info`: right-sidebar tab; non-note files switch to it only if the sidebar is
    open, and opening a note again restores the previous tab (private `selectTab`/`currentTab`).
  - `odd-explorer`: hidden files toggle (eye button in the explorer header, personal) that
    feeds dot-files into the vault via the **private `vault.onChange`** (rescans on focus,
    vault events, every 15 s; `.git` and the config dir never shown; patterns in settings).
    Paste files: ⌘V in the explorer / folder menu, reads Electron clipboard (macOS
    NSFilenamesPboardType + public.file-url, Windows CF_HDROP/FileNameW, Linux uri-list),
    copied picture → PNG. Page icons: `icon:` frontmatter, emoji picker (unicode-emoji-json),
    button before `inlineTitleEl` (private), explorer icons via generated `<style>` on
    `data-path`.
  - Build: externals narrowed to what Obsidian ships, so extra CodeMirror packages get bundled.

- **First round of testing feedback (2026-11-29), fixed, not yet re-tested in Obsidian:**
  git-sync 0.2.3 (extension tag right-aligned, sync marks fixed width), file-views 0.2.0
  (own line tokenizer + CSS classes instead of CodeMirror's HighlightStyle, because colours
  didn't show in Obsidian; probably a version mismatch with the CodeMirror Obsidian ships;
  `@codemirror/streamparser` is bundled; Figma uses Figma's public embed, no token; no "open
  in default app" header buttons), xlsx 0.2.0 (CSV/TSV tables, "Edit as text"), explorer 0.2.0
  (single click never leaves Obsidian: unknown files → code view if text, else a placeholder
  page; double-click → default app except notes/canvas/code/CSV; `.git` and `.obsidian` shown,
  only their heavy parts hidden; quiet properties + icon-only pages hide the block),
  gallery 0.1.1 (opens in the current tab as the active, navigable page).

- **odd-comments 0.1.0 (2026-11-29, written, NOT yet tried in Obsidian, unreleased).** Design from §5:
  `[💬id]` marker after the selection (or end of line) → badge in live preview / reading view /
  canvas text cards (raw text when the cursor touches it, coloured in source mode, tinted line);
  one JSON per thread in `.comments/` (`anchor`: marker / node / file, `quote`, messages),
  resolved → `.comments/archive/`, deleted after 30 days on startup. Panel: "This page" (page
  order, reply box, jump, resolve; resolved list with reopen) and "All open" (by file, jump).
  Header "💬 N" button, ribbon icon, editor / file / canvas-card menus, commands. Renames update
  `path`; orphan threads (teammate renamed the file) are found again by marker. `.comments/` is
  re-scanned on focus, vault `raw` events (private) and every 10 s. Name: localStorage, falls back
  to git-sync's. Canvas via private API (guarded, falls back to whole-file). git-sync labels
  `.comments/` files and says "update comments" in commit messages (in the unreleased 0.2.3).
  Not done: editing/deleting messages, mentions, explorer badges, share-site hiding of markers.

- **Pinned Obsidian version: 1.15.1** (`TESTED_OBSIDIAN_VERSION` in `shared/`). Odd Manager's
  settings show it at the top and warn when the running Obsidian differs. Bump it only after
  re-testing the plugins (several use private APIs) on the new version.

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
1. **Deploy the relay** — manifests written in blocco-infra but **uncommitted**:
   `oddsidian-application.yaml`, `kubernetes/oddsidian/` (namespace, 5Gi PVC, deployment
   + service with pinned clusterIP `10.43.0.60`), ingress entry + TLS host in
   `kubernetes/ingress.yaml`, `examples/oddsidian/` secrets. To do: create
   `oddsidian-secret` + `github-registry` in the cluster, set the image `sha-*` tag
   (currently `:latest`), commit + push blocco-infra.
2. **git-sync conflict resolution UI** (§3): md line merge (`@codemirror/merge`),
   canvas semantic merge by node/edge id, per-file current/incoming for others.
3. Manager: third-party plugins in the lock file (see "No plugin drift").
4. Relay: Gitea webhook → pull vault → share site; presence WebSocket; per-user auth.
5. Try the quick-win plugins in Obsidian, fix, release (bump not needed for the first 0.1.0),
   pin them in the manager.
6. **Images plugin** (§5 "Images: resize + WebP"), after the quick-win round is done.
   Then block editing, tables.
7. **Try odd-comments in Obsidian** (canvas parts especially: private API), fix, release, pin.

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

- Mark **pages or folders** as shared: a frontmatter flag `share: ...` and/or a
  `.share.json` listing folders.
- The share site exposes them as **downloadable / previewable items**, with smart web
  rendering of `.md` (and canvases if possible).
- Flow: GitHub Action/webhook notifies the relay → relay pulls the changes into its static
  folder (or syncs to S3) → serves on the fly.
- Access: public links and/or sections protected by **email + password** (per section).
- md rendering: markdown-it plus plugins for wikilinks, callouts and embeds. **Must also
  support our custom syntaxes** (text colour, comment markers → hide them, gallery code
  block, `.table` files).
- Canvas: render from JSON Canvas (medium effort).
- Look at **Quartz** (open-source static site generator for Obsidian vaults) for
  rendering ideas or reuse.

---

## 5. Backlog (agreed, after git-sync)

Rough effort: easy = days, medium = 1-2 weeks, design-heavy = multi-week.

**xlsx preview** (easy). Existing plugins are ugly and try to do too much. Wanted:
read-only, sane decent UI, **copyable text**, plus a button to open the original in the
OS default app (`app.openWithDefaultApp`). SheetJS. Exact Excel formatting (merged cells,
colours) is a nice-to-have.

**Code file viewer/editor** (easy). For code-like files (`.ts`, `.js`, `.py`, `.json`,
`.gd`, `.cs`, `.shader`…): CodeMirror 6 view with basic highlighting, line numbers,
multi-cursor, small conveniences. **No formatting, linting or language servers.**

**All files in the explorer**: already native ("Detect all file extensions"; unsupported
files already open with the OS app on a single click). Renaming extensions from the
explorer is **not crucial; maybe later**.

**"Technical files" toggle** in the explorer. Dot-files (`.gitignore`, `.gitattributes`,
`.comments/`) are already hidden by Obsidian. The toggle would hide/show other technical
files (configurable patterns). Later.

**Figma links as files** (easy). A `.figma` file (small JSON holding the URL and a name)
that appears in the explorer. Its view mainly shows the name and an open link; optionally
an embed preview (needs a Figma login inside Obsidian, medium) or a thumbnail via the
Figma API with a token (safer).

**HTML runner** (easy). The user vibe-codes self-contained HTML sketches; they should open
as a page inside Obsidian (Chromium). Use a sandboxed iframe with no Node access.
Relative assets can be resolved via Obsidian resource paths if needed later.

**Comments** (design-heavy). The user's design:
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

**Block-style editing** (easy/medium).
- Typing `/` in md opens a popup of md block types to insert (headings, lists, checkbox,
  quote, code, table, callouts, divider, gallery…) via `EditorSuggest`.
- The same kind of popup/toolbar appears when text is selected.
- **Text colour** via a markdown syntax extension that **stays readable raw** (e.g.
  `==red:text==`). Rendered in the editor's live preview and in reading view. The user
  accepts that it won't render outside Obsidian (except on our share site).
- **Admonitions/banners = native Obsidian callouts** (`> [!warning]`), offered in the menu.

**Paste files into the explorer** (medium, nice-to-have, not critical). Copy a file in the
OS, paste into the explorer → copied into that vault folder. Needs OS-specific clipboard
reading (macOS `public.file-url` / `NSFilenamesPboardType`, Windows `FileNameW`). Drag &
drop from the OS already works natively.

**Emoji iconizer** (easy). A button next to the title of the open document opens an emoji
picker. Originally the user wanted the emoji inserted as the first glyph of the title, but
since the title IS the filename (renaming → link rewrites and git churn), we agreed on an
**`icon:` frontmatter property** that is displayed (title area, probably the explorer too).

**Image gallery** (easy).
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

**Images: resize + WebP** (medium; requested 2026-11-29, after the quick-win round).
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

**File info panel** (easy). When a binary/non-md file is opened or selected, automatically
select an Info tab in the right sidebar (if the sidebar is open): size, created, modified,
image resolution, video duration, and so on.

**Presence / activity** (medium-high). Via the relay WebSocket, each Obsidian broadcasts
which pages are open, whether the user is **active (interacted in the last 2 minutes)**,
and dirty/unsaved edits. Other clients show a **coloured icon + letter** next to files in
the explorer. Explorer decoration uses private DOM, so it's fragile across updates.

**Video**: already native (mp4, webm, mov H.264…; the "missing" case was just a hidden
file). Unsupported codecs (ProRes, some HEVC) fall back to the OS default app. No work.

---

## 6. Suggested order
1. ✅ Monorepo skeleton + shared build + CI.
2. **git-sync** (the core; it validates the git choice). ✅ except the conflict UI.
3. ✅ Manager plugin + lock file (+ one-liner installer).
4. Relay skeleton (registry endpoint first, then webhook/share, then presence).
   ✅ registry, runs locally; not deployed yet.
5. Quick wins: file info, html runner, code viewer, xlsx, gallery, figma, iconizer.
6. Images plugin: drag-to-resize embeds, auto WebP conversion.
7. Block editing / colour syntax.
8. Comments, then tables.
