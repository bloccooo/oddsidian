# Handoff: team Obsidian plugins + relay

Written at the end of a planning-only Claude Code session (no code written yet).
Target repo folder: `~/Desktop/blocco-obsidian` (this monorepo).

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
| `plugins/manager/` | ✅ |
| `plugins/<our-other-plugins>/` (downloaded) | ❌ gitignore |
| `plugins/<id>/data.json` | ✅ unless it holds tokens or personal data |
| `hotkeys.json`, `appearance.json`, `themes/`, `snippets/` | team choice (shared snippets handy) |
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
1. Monorepo skeleton + shared build + CI.
2. **git-sync** (the core; it validates the git choice).
3. Manager plugin + lock file (can start by copying built files manually).
4. Relay skeleton (registry endpoint first, then webhook/share, then presence).
5. Quick wins: file info, html runner, code viewer, xlsx, gallery, figma, iconizer.
6. Block editing / colour syntax.
7. Comments, then tables.
