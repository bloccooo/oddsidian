# oddsidian

Our team's extensions for [Obsidian](https://obsidian.md): sync with git, comments, tables,
galleries, sharing and more, installed and kept up to date automatically.

## Add Oddsidian to your vault

A _vault_ is just the folder Obsidian opens. Oddsidian adds one small plugin to it,
**Odd Manager**, which then installs and updates all the team's other plugins for you.

**1. Open a terminal in your vault folder and paste this:**

```sh
curl -fsSL https://raw.githubusercontent.com/bloccooo/oddsidian/main/install.sh | sh
```

It finds your vault (even if you're in a subfolder), adds Odd Manager, and asks before
changing any of your existing Obsidian settings.

_Note: Oddsidian assumes you are syncing via git your obsidian vault with your team. Some obsidian settings are ignored and remain personal (hotkeys, appearance, themes, ...), while other are shared across the team (general app behavior, plugins, ...) to ensure a collective cohesive experience. The install script will offer you to override some of these shared settings with some default ones, mostly that is useful only when creating a new project._

_The Odd plugins are tested and pinned to **Obsidian 1.15.1**: install that version and turn off
automatic updates (Settings → General). Odd Manager's settings show whether you're on it._

**2. In Obsidian:** open (or reload) the vault, then:

- _Settings → Community plugins_ → turn off **Restricted mode**, check **Odd Manager** is on.
- If your team uses the relay (shared links, who's online): _Settings → Odd Manager → Relay_ →
  turn on **Use relay features**, then paste the **team token** (ask a teammate).

That's it: the team's plugins install themselves.
If the vault is shared with git, you can push the changes so teammates get this setup too.

## Day to day: syncing with Git sync

- **Sync** (the ↻ button in the left ribbon) does everything: saves your changes, gets
  your teammates' changes, and sends yours. The number on it is how many files aren't
  synced yet; a purple dot means teammates have changes for you.
- The **status bar** (bottom right) tells you about the note you're on:
  ✓ Synced, ● Not synced, ↑ Not pushed yet, ↓ Teammate changes to get.
- Unsynced files are **coloured in the file list** (M = modified, A = new).
- To send only one note: **Push** next to it in the sync panel (or the _Push only this file_ command).
- Click the status bar for the **sync panel**: every changed file, with _Push_ and
  _Discard_ per file, and a _Vault settings_ section for hidden Obsidian settings.
- If a teammate changed the same file, nothing is lost: Sync opens **Resolve conflicts**.
  For each file keep yours, theirs or both, or combine text files line by line, then
  **Finish sync**. (With git older than 2.38 the sync is just cancelled and lists the files.)

## The other team plugins

Each has a short README in its folder (`plugins/<name>/README.md`).

- **Files**: code and text files (`.ts`, `.py`, `.gd`, `.cs`, `.shader`, `.json`, `.gitignore`…)
  open in an editor with colours, line numbers and several cursors. Spreadsheets (`.xlsx`,
  `.xls`, `.ods`, `.csv`) show as a read-only table you can select and copy. SVGs show as a picture
  with a switch to their code. 3D models (`.glb`, `.gltf`, `.fbx`, `.obj`, `.stl`, `.dae`) open in a
  viewer you can turn around. HTML sketches open as a
  live page. **New… → Figma link** (top of the file list) makes a `.figma` file with Figma's live
  preview; `![[name.figma]]` shows it inside a note. **⌘I** (with Odd Keys) opens the right sidebar's
  **File info** tab; for pictures, video, audio and 3D models the status bar shows size or length.
- **Gallery**: clicking a folder that's mostly images shows it as a gallery. Click a picture to see
  it big; ← → to browse. In a note: a ` ```gallery ` block with a folder path inside.
- **Comments**: select text → right-click → _Add comment_, or the comment button at the top right of
  a note (comments on the selection, or the whole note). Right-click a canvas card or empty
  canvas space works too. A 💬 mark shows where; the Comments panel (💬 in the left ribbon) has replies, _Resolve_ and a list
  of every open comment. Resolved comments vanish after a month. On a picture, **Draw instead** lets you
  scribble, box, circle, point or write on it: the drawing stays on the picture until it's resolved.
- **Pictures**: hover a picture in a note and drag the handle in its corner to resize it. Pictures you
  paste or drop are saved as smaller WebP files (animated ones, SVGs and `*.raw.jpg`-style names are
  left alone). A gallery's ⋯ menu → _Make pictures smaller_ for ones already there.
- **Explorer extras**: single click opens files in Obsidian, **double-click** opens pictures,
  videos, spreadsheets… in their own app. The eye button shows hidden files (`.git`, `.obsidian`,
  `.gitignore`…). ⌘V / Ctrl+V on a folder pastes files copied in Finder / Explorer. _Add icon_
  above a note title picks an emoji. Properties at the top of notes are kept quiet. Enter renames
  the file or folder you just clicked, ⌘⌫ deletes it, ⌘D duplicates it, ⌘C copies it (⌘V pastes a copy). The left bar is tidied (canvas, quick switcher, command palette icons
  hidden) and holds the people button at its bottom.
- **Sketch**: right-click in a note (or type `/`) → **Sketch** for a small drawing board you can
  edit again later, or **Scan paper** to take a photo of a sheet (or use the camera; on a Mac that needs a small helper app, see the plugin's README),
  straighten it and clean it up.
- **Tables**: _New… → Table_ at the top of the file list. Click a cell to select it, again (or Enter) to edit,
  click a column's name for its type and tags, its ⋯ for sort, filter, group…, drag the ⋮⋮ handle to
  move rows. Shift+click selects cells: ⌘C / ⌘V copy and paste them (also to and from spreadsheets), Backspace / Delete empties them.
  Sort / Filter / Group at the top are shared with the team.

- **Activity**: a tab with what the team did, newest first: mentions for you pinned on top, then
  comments, plugin and settings updates, and file changes summed up per person and work session.
  New things are marked until you click them or _Mark all as seen_. Filters for comments, plugins &
  settings, files. Opens at startup (your choice) and from the Activity button in the left bar.
- **Edits**: type `/` at the start of a line to add a heading, list, checkbox, callout, table, Figma
  preview or gallery. Type `@` and part of a file name to link that file. Select text for a toolbar:
  bold, italic, headings, highlight and text colours, footnotes, callouts…
- **Keys**: _Settings → Odd Keys_ lists the shortcuts most people know (⌘P find a file, ⇧⌘P
  commands, ⌥↑/↓ move lines, ⌘D next match, ⌘I File info…) with **Apply** per row or **Apply
  all**. Nothing changes until you click; applied shortcuts are yours to change in Settings → Hotkeys.
- **Agent**: stopped and retired, see HANDOFF.md §4.

## What's in this repo

````
plugins/manager/    odd-manager: the only plugin committed into the vault; installs the rest
plugins/git-sync/   odd-git-sync: one Sync button, per-file push/discard, always on main
plugins/files/      odd-files: code/text editor, spreadsheet preview (SheetJS), SVG view, 3D viewer (three.js), HTML runner, .figma link files, File info sidebar tab
plugins/gallery/    odd-gallery: gallery view, lightbox, ```gallery code block
plugins/explorer/   odd-explorer: file list and left bar: hidden files, New… menu, paste from the OS, note icons, other plugins' badges
plugins/comments/   odd-comments: comment threads on text, files, canvas cards, drawings on pictures (.comments/)
plugins/images/     odd-images: drag-to-resize pictures in notes, added pictures saved as WebP
plugins/sketch/     odd-sketch: sketches in notes (editable SVG), paper scanned with the camera
plugins/table/      odd-table: .table files: small tables with tags, dates, sort/filter/group
plugins/edits/      odd-edits: / block menu, @ file links, selection toolbar, coloured text
plugins/keys/       odd-keys: recommended keyboard shortcuts, applied on request (settings tab cheat sheet)
plugins/activity/   odd-activity: the Activity tab (git history + comments, summed up per work session)
plugins/agent/      odd-agent: retired, kept for reference (HANDOFF.md §4)
plugins/identity/   odd-identity: team profiles (name, initial, colour, email) used by the others (.people/)
plugins/share/      odd-share: share pages/files/folders through a secret link on the relay (.shares/)
plugins/presence/   odd-presence: who's on which note, unsynced changes, warnings (relay WebSocket)
relay/              Node service (Hono): plugin registry, vault clones, share site, presence hub
shared/             TS types/helpers shared by plugins and relay (lock file, registry, shares, markdown)
vault-template/     .gitignore, .gitattributes (LFS), shared .obsidian settings for the vault
install.sh          the one-liner installer (Odd Manager + vault-template/), served from GitHub
scripts/            build-plugins.mjs (one esbuild build for every plugin), build-registry.mjs (CI),
                    test-changed.mjs, check-installer.mjs + check-obsidian-version.mjs (pnpm lint)
dev/                docker compose for running the relay locally
````

Infra (k8s manifests) lives in [blocco-infra](https://github.com/bloccooo/blocco-infra)
under `kubernetes/oddsidian/` + `oddsidian-application.yaml`.

## Development setup

```sh
nvm use            # node 24
corepack enable    # pnpm 10.14
pnpm install
```

Secrets come from `envi` (tag `oddsidian`, vault "Blocco Vault"):

| Key                               | Used by        | What                                                            |
| --------------------------------- | -------------- | --------------------------------------------------------------- |
| `TEAM_TOKEN`                      | relay, plugins | Shared bearer token (≥ 24 chars) teammates paste in odd-manager |
| `CEMBRO_VAULT_REPO_GIT_TOKEN`     | relay (dev)    | Gitea token, read-only on the cembro repo (the relay's clone)   |
| `CEMBRO_VAULT_REPO_WEBHOOK_TOKEN` | relay (dev)    | Optional: secret of a Gitea webhook pointed at the local relay  |

Locally, `dev/docker-compose.yaml` passes `TEAM_TOKEN` as `CEMBRO_VAULT_TEAM_TOKEN` too.

## Plugin development

```sh
pnpm dev-plugins ~/path/to/test-vault     # watch + copy into <vault>/.obsidian/plugins/<id>/
pnpm build-plugins                         # production build into dist/plugins/<id>/
pnpm build-plugins --only git-sync         # just one
```

Install the community **Hot Reload** plugin in the test vault: the build drops a
`.hotreload` marker so plugins reload on every rebuild.

Careful when pointing `dev-plugins` at a real team vault: odd-manager reinstalls the
version pinned in `team-plugins.json` on startup, overwriting a dev build with a
different version number. Use a throwaway vault, or `--only <plugin>` and reload
without restarting.

Conventions:

- Plugin ids are namespaced `odd-*` (the manager only ever touches `odd-*` plugins).
- Each plugin: `manifest.json` (version = source of truth), `src/main.ts`, optional `styles.css`.
- Desktop-only plugins set `"isDesktopOnly": true`; the manager tells mobile users.
- Shared code goes in `shared/` (`@oddsidian/shared`), bundled into each plugin. Obsidian helpers
  (open in default app, local settings) live in `@oddsidian/shared/obsidian`.
- Only the packages Obsidian provides at runtime are external (`obsidian`, `electron`, the core
  `@codemirror/*` and `@lezer/*` packages, see `scripts/build-plugins.mjs`); anything else
  (e.g. `@codemirror/legacy-modes`, SheetJS) is bundled.
- Keep plugin logic Obsidian-free where possible (`src/**/*.ts` without `obsidian` imports) so
  vitest can test it; `obsidian` has no runtime code outside the app.
- Personal data (names, tokens, show-hidden toggle) goes in local storage (`loadLocal` in
  `@oddsidian/shared/obsidian`), never `data.json` (data.json is committed to the vault).
- Plugins talk to each other through `pluginMethod` / `callPlugins` (`shared/`), never hard
  dependencies.
- Private Obsidian APIs are always guarded and listed in the plugin's README.
- **Settings tabs: every text in a `Setting` row** (`setName` / `setDesc`, fragments for code
  samples), never free `createDiv` / `<p>` text (it looks misaligned). Layout and wording:
  [Writing settings pages](#writing-settings-pages).
- **Plain-language UI**: teammates aren't technical. Short labels ("Reply…", "Resolve").
- **Sidebar tabs: use `singleLeaf(app, type)`** (`shared/src/obsidian.ts`); plain
  `getLeavesOfType` + `getRightLeaf` created duplicate/ghost tabs after plugin updates.
- **`FileView.canAcceptExtension` must be narrow**: Obsidian keeps a tab's view when it accepts
  the next file (a placeholder view returning `true` trapped videos/code/CSV).
- **Code colouring** uses our own tokenizer emitting `odd-tok-*` classes
  (`plugins/files/src/code/tokenize.ts`). CodeMirror's `HighlightStyle` does NOT show in
  Obsidian (version mismatch); don't go back to it.
- Before handing back a change: `pnpm format && pnpm lint`, then test and build only what
  changed (details in `CLAUDE.md` → "Checks before handing back").

## Writing settings pages

A settings tab is where a teammate finds out what a plugin does, so every tab reads the same way.
Helpers: `settingsIntro`, `settingsSection`, `settingsHowItWorks`, `settingsFootnote` and
`toggleSetting` in `@oddsidian/shared/obsidian`.

**Layout**, top to bottom:

1. **One-liner**: `settingsIntro(el, "Odd Activity", "Gives you a homepage with the latest changes and
activity of everyone in the vault.")`, shown as "**Odd Activity:** Gives you…". One sentence saying
   what the plugin **lets you do**. No list of features or details (those go in How it works).
2. Live status, if any (Odd Presence's connection and who's here).
3. **Vault settings**: `settingsSection(el, "vault")`. Settings saved in `data.json`, committed, so the
   same for the whole team.
4. **My preferences**: `settingsSection(el, "mine")`. Settings that apply only to you, on this
   computer (local storage), including buttons that only touch your copy (Reset activity page). Always
   right before How it works.
5. **How it works**: `settingsHowItWorks(el, [[feature, explanation], …])`, one box per main feature.
6. **Footnote**: `settingsFootnote(el, "…")`, light text outside any box. Which other Odd plugins it
   needs or works with, and the rare behind-the-scenes fact a teammate may need. Nothing else.

A section with nothing in it is left out (no empty heading). Inside a section, settings can be grouped
under a topic heading only when there are many of them. A plugin with nothing to set (Odd Tables)
still has a tab with 1 and 5. Odd Manager is the exception: it's a control panel (its own update, team
plugins, relay, Obsidian version), with no one-liner and no How it works.

**Settings**

- The name says what it does, in a few words: "Wrap long lines", "Show me to teammates".
  Not "Line wrapping" or "Enable presence visibility".
- The description says what changes. The section heading already says who it applies to: no "Shared
  with the team" or "Only on this computer" sentences.
- If a setting needs a word that isn't self-evident (properties), the description says what it is.
- Something always wanted isn't a setting (resizing pictures is just on with Odd Images).
- Linking to another plugin: a row named "Your profile" with "Edit profile" / "Set up" buttons
  (see Odd Comments, Odd Git Sync), in My preferences.

**How it works boxes**

- Say **where** a feature is and what it does, above all the invisible or hard-to-find parts
  (something that happens at startup, after a sync, a right-click entry). Don't explain what's
  self-evident once you see it: filters, how a mention or a table cell works, keyboard basics people
  already expect.
- Title: the feature, as a short noun or verb phrase ("Draw on pictures", "Comments overview").
- Text: 1–2 sentences. Name the real buttons and menu items exactly as they read in the app.
- No implementation details (where files are kept, which plugin draws what) and no "Needs" box: those
  go in the footnote, if anywhere.

**Words**: Obsidian's own vocabulary, so what teammates read here matches Obsidian's menus and help.
**note** (a Markdown file; never "page", which is only for web pages such as Odd Share's), file,
folder, canvas, properties, vault, file list, left bar, right sidebar, sync / push (Odd Git Sync's
buttons), teammate, computer (not device), picture (not image). Shortcuts as ⌘V (Ctrl+V). No git,
JSON or plugin-internals words, except where the user really meets them (Git LFS).

**When you change a plugin**: a new feature gets a How it works box if it isn't self-evident, a new
setting goes under Vault settings or My preferences, and the one-liner still has to be true.

## Releasing plugins

Bump `version` in a plugin's `manifest.json` and push to `main`. The `Plugins` workflow
creates a GitHub release `<id>-<version>` with `manifest.json`, `main.js`, `styles.css`,
then rewrites **`registry.json`** (every published version, from the git tags;
`scripts/build-registry.mjs`) on the fixed release `registry`. That file is the source of truth:
the relay serves it at `/api/registry` (re-read every minute, or right away when an unknown version
is asked for) and serves the files, so teammates need no GitHub access. Odd Manager without the
relay and `install.sh` read it too. GitHub's own release list is never used: on 2026-12-02 it
lagged for hours. Don't delete the `registry` release (the next push to `main` recreates it). Then, in the vault, Settings → Odd Manager → **Update all**
bumps `.obsidian/team-plugins.json`; push it and everyone gets the update on next sync.

## Relay

```sh
pnpm dev-relay            # docker compose, http://localhost:8787
pnpm build-relay-image    # same image CI builds
```

| Route                                 | Auth         |                                               |
| ------------------------------------- | ------------ | --------------------------------------------- |
| `GET /health`                         | –            | liveness                                      |
| `GET /api/registry`                   | bearer       | `{plugins: {id: {versions, latest}}}`         |
| `GET /api/plugins/:id/:version/:file` | bearer       | release file, cached on disk                  |
| `GET /api/vaults/:vault`              | vault bearer | vault status: served commit, last pull, error |
| `POST /api/vaults/:vault/sync`        | vault bearer | "Publish now": pull, then status              |
| `POST /api/vaults/:vault/webhook`     | Gitea HMAC   | push to the branch → pull in background       |
| `GET /api/vaults/:vault/presence`     | 1st message  | WebSocket: presence hub (PRESENCE.md)         |
| `GET /:vault/s/:slug-:token/…`        | the link     | share site (`?raw=1`, `&download=1`)          |

**Vaults.** One relay serves several vaults (design + roadmap: [SHARE-SITE.md](SHARE-SITE.md)).
`VAULTS_FILE` points at `{"vaults": [{"name", "repo", "branch"?}]}` (dev: `dev/vaults.json`);
each vault's secrets come from env, named after the vault (`<NAME>` = vault name upper-cased,
`-` → `_`; for `cembro`: `CEMBRO_VAULT_…`):

| Env var                           | Required | What                                                                                                           |
| --------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| `<NAME>_VAULT_TEAM_TOKEN`         | yes      | Team token teammates paste in Odd Manager (≥ 24 chars, comma-separated for rotation). Also opens the registry. |
| `<NAME>_VAULT_REPO_GIT_TOKEN`     | no       | Read-only git token on the vault repo, for the relay's clone (empty = public repo).                            |
| `<NAME>_VAULT_REPO_WEBHOOK_TOKEN` | no       | Secret of the repo's push webhook (empty = webhook off, Publish now only).                                     |

In production (blocco-infra) they come from the `oddsidian-secret` k8s secret, with the same
key names. The relay keeps its own clone in `$DATA_DIR/vaults/<name>`.
`TEAM_TOKEN` (global, registry only) becomes optional once vaults are configured.

To test the plugins against it: in the vault, Settings → Odd Manager → **Relay**: turn on
"Use relay features", relay URL `http://localhost:8787`, vault name `cembro`, team token.
**Set the URL back to `https://oddsidian.blocco.studio` before pushing the vault**: URL and
vault name live in the committed `data.json` (the token stays on the device). With relay
features off, Odd Manager reads `registry.json` and downloads plugins straight from GitHub releases.

CI (`CI Build`) pushes `ghcr.io/bloccooo/oddsidian-relay:sha-xxxxxxx`; deploy by updating
the image tag in `blocco-infra/kubernetes/oddsidian/relay-deployment.yaml`.

## Installer

`install.sh` downloads the latest `odd-manager-x.y.z` release (version from `registry.json`) and the files of
`vault-template/` straight from GitHub (the repo is public; no token needed). Its
`TEMPLATE_FILES` list must match `vault-template/`: `pnpm lint` checks it. Files marked
`missing` (lock file, enabled plugins) are only created, never overwritten. Test a branch
with `ODDSIDIAN_REF=my-branch`.

## Tests

`pnpm test` runs everything (CI does this). `pnpm test:changed` runs only the packages with
uncommitted changes (new files included) plus those depending on them: a change to `shared/`
or to root config (`package.json`, lockfile, `tsconfig.base.json`) tests everything.
git-sync's tests run real git against a bare remote and two clones (needs `git` and
`git-lfs` installed) and take a few minutes; the rest take seconds.

## Decisions

- **Git for sync.** File-sync clients (kDrive, Dropbox…) have no merge logic and Obsidian
  rewrites its files constantly: endless conflicts. Obsidian Sync (paid, no API), Self-hosted
  LiveSync (data in CouchDB) and Relay (CRDT) were considered; git wins on history, blame,
  rollback and makes publishing trivial. It's wrong only if people often type in the same note
  at once (Odd Presence warns about that). Always `main`, no branches.
- **Shared settings.** Everything in `.obsidian/` is shared **except** `appearance.json`,
  `hotkeys.json`, `themes/`, `bookmarks.json` (+ the always-ignored `workspace*.json`,
  `graph.json`): everyone "lives in the same space". Downloaded plugin folders are gitignored
  except `odd-manager`; a plugin's `data.json` is committed unless it holds personal data.
  "Automatically update internal links" and "Detect all file extensions" must stay on.
- **No plugin drift**: nobody should run plugins only they see (third-party plugins in the lock
  file: planned).
- **Several small plugins grouped by area**, not one big one, so one bug doesn't take
  everything down. Plugin sources never live in the vault.
- **One relay** (Docker) for every web service: registry, share site, presence. Deployed to the
  blocco k3s cluster through blocco-infra, host `oddsidian.blocco.studio`, once the v1 of the
  suite is done.
- The team token protects nothing for the registry (the repo and releases are public); it
  matters for the share site and presence.
- **Desktop first**: mobile isn't a priority; desktop-only plugins just say so.
- **Security**: plugin code runs with full access to every teammate's machine. Pushing a plugin
  = pushing an executable to everyone; only trusted people publish or bump versions.

## Status

Built: every plugin listed above (versions: each `manifest.json`), the
installer, the relay (registry, vault clones, share site v1; runs locally, not deployed).
What's next: [HANDOFF.md](HANDOFF.md) and [todo.md](todo.md).
