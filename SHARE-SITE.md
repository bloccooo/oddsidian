# Share site: design + roadmap

Agreed with the user on 2026-11-29. Replaces an earlier sketch in HANDOFF. Phase checkboxes
track progress, so update them as work lands.

---

## 1. Multiple vaults on one relay

`oddsidian.blocco.studio` is the relay for **every** Blocco vault (cembro first), so the
share site, the webhook and (later) presence are all **per vault**.

| Route                                 | Who                                                  | What                                                                      |
| ------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `GET /health`                         | public                                               | liveness                                                                  |
| `GET /api/registry`, `/api/plugins/…` | any token (global `TEAM_TOKEN` or any vault's token) | plugin registry, **shared by all vaults** (the plugins are public anyway) |
| `GET /api/vaults/:vault`              | that vault's token                                   | status: last pulled commit, time, error                                   |
| `POST /api/vaults/:vault/sync`        | that vault's token                                   | "Publish now": pull now                                                   |
| `POST /api/vaults/:vault/webhook`     | Gitea HMAC signature                                 | push on `main` → pull                                                     |
| `GET /:vault/s/:share/…`              | the share link (later: + email sign-in)              | the share site                                                            |
| `/:vault/ws`                          | that vault's token                                   | **reserved** for presence (not built)                                     |
| `GET /:vault`                         | —                                                    | plain 404: you can't list a vault's shares                                |

- Vault names: `[a-z0-9][a-z0-9-]{0,39}`. Reserved (can't be vault names): `api`, `health`,
  `ws`, `s`, `static`, `assets`, `favicon.ico`, `robots.txt`.
- **Vault list = config file in blocco-infra** (ConfigMap → `VAULTS_FILE`, JSON):
  `{ "vaults": [{ "name": "cembro", "repo": "https://git.blocco.studio/bloccooo/cembro.git" }] }`
  (optional `branch`, default `main`). Adding a vault = one PR in blocco-infra + secrets.
- **Secrets per vault**, as env vars from the k8s secret (`NAME` = vault name upper-cased,
  `-` → `_`):
  - `<NAME>_VAULT_TEAM_TOKEN`: team token for that vault, comma-separated for rotation, ≥ 24 chars.
    Teammates paste it in Odd Manager (it also opens the registry).
  - `<NAME>_VAULT_REPO_GIT_TOKEN`: Gitea read-only token (sent as HTTP basic auth through
    `http.extraHeader` in the environment, never written into the clone's config).
  - `<NAME>_VAULT_REPO_WEBHOOK_TOKEN`: Gitea webhook secret.
  - The global `TEAM_TOKEN` becomes optional (registry only).
- **Display name** of a vault ("Blocco · Cembro" in the header) is set **in the vault**, in
  Odd Share's settings (committed `data.json`); the relay reads it from its clone.
- Storage: one PVC, `/data/plugins/` (registry cache) + `/data/vaults/<name>/` (clones) +
  `/data/cache/<name>/` (rendered pages). Grow the 5Gi PVC to fit the vaults incl. LFS.

## 2. Marking things as shared (in the vault, plugin `odd-share`)

- One file per share: `.shares/<slug>.json`. A share is a **named bundle** with **one link**.
  The same file may be in several shares.
  ```json
  {
    "name": "Press kit",
    "token": "x7f2k5q4m7c3h6wz",
    "access": "link",
    "paths": ["Press", "Design/Combat.md"],
    "expires": "2027-01-15",
    "createdBy": "ada-k3f9",
    "createdAt": "2026-11-29T10:00:00Z"
  }
  ```
  - `slug` = file name, fixed at creation (renaming the share changes `name` only, so the link
    survives). `token`: 16 chars of lowercase base32 (80 bits). Link =
    `https://oddsidian.blocco.studio/<vault>/s/<slug>-<token>/`.
  - `access`: `"link"` now; `"email"` in phase 7 (adds `"allow": ["ana@x.com", "*@publisher.com"]`).
  - `expires` optional (date, inclusive). `paths`: vault paths, folders or files (the relay
    decides which by looking at the git tree).
- **Folders are recursive and live**: subfolders included, files added later appear.
  Never shared, even inside a shared folder: any dot-file/dot-folder (`.obsidian`,
  `.comments`, `.people`, `.shares`, `.git*`…).
- **Any teammate can share.** Sharing writes the `.shares` file and **pushes that file
  immediately** (git-sync's per-file push). Only that file: shared pages appear as last
  pushed. Plus **Publish now** (pings `POST /api/vaults/:vault/sync`).
- **Reset link** = new token (old link → "no longer shared"). Renames/moves of shared files
  rewrite `paths` in every `.shares/*.json` (like odd-table does for links).
- UI: file explorer badge on shared files/folders, page header button ("Shared in Press kit"
  - Copy link), a **Shares** side panel (list, edit items/access/expiry, copy/reset link,
    delete). Settings: site name (Odd Share); relay URL, vault name and token live in
    Odd Manager → Relay (one place for every relay plugin, see PRESENCE.md P0).

## 3. Publishing pipeline (relay)

- Gitea webhook (push to `main`) or Publish now → relay pulls its **full clone** of the vault
  (`fetch` + `reset --hard` + `git lfs pull`; the relay's clone is its own, nothing is ever
  pushed). One pull at a time per vault; a request during a pull schedules one more.
  Clone on startup if missing, pull on startup.
- Only what's pushed to `main` is ever visible.
- **Render on request, cached by git blob hash** (`git ls-tree -r HEAD` gives path → blob).
  No static rebuild. Cache key also includes the renderer version.
- What a share link can reach, computed per share per commit:
  1. the shared paths (folders expanded recursively, dot-paths removed),
  2. plus anything **embedded** by a reachable note/canvas (images, PDFs, transcluded
     notes, recursively): shown inline, but only through the embedding page (no listing).
     Everything else → 404 "no longer shared" page.

## 4. Share site behaviour

- URL inside a share: `/<vault>/s/<slug>-<token>/<vault path>` (e.g.
  `/cembro/s/press-kit-x7f…/Design/Combat.md`). Landing page = list of the share's items
  (or the item itself if there's only one).
- Look: close to Obsidian's default theme, auto light/dark, small Blocco logo + vault
  display name in the header. Breadcrumbs + **Download** on every page; a sidebar tree of the
  share only when it has more than one item. `noindex` everywhere. No search, no stats (v1).
- Gone (deleted, un-shared, link reset, expired): polite "This is no longer shared" page,
  404 status, no reason given.
- Links to things not reachable → **plain text** (no link, no file name leaked).

### Rendering per file type

| Type                                | Rendering                                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.md`                               | Own markdown-it renderer in `relay/src/site/` (see below). Properties (frontmatter) hidden.                                                             |
| `.canvas`                           | Pan/zoom viewer: text cards as markdown, images, groups, edges + labels; file cards link to the file if reachable, else a grey card with the name only. |
| `.table`                            | Saved view (sort/filter/group/widths); visitors can re-sort/filter locally, never saved. Cell comments hidden.                                          |
| `.xlsx` `.xls` `.ods` `.csv` `.tsv` | Read-only table (SheetJS, like Odd File Views).                                                                                                         |
| `.figma`                            | Card: name + "Open in Figma" link (no embed).                                                                                                           |
| `.html`                             | Source view; **Run** opens it in an `<iframe sandbox="allow-scripts">` (no same-origin: can't read cookies or call the API).                            |
| text/code (odd-file-views list)     | Read-only CodeMirror, no highlighting, line numbers, wrap toggle; plain `<pre>` over a few MB.                                                          |
| images, PDF, video, audio           | Browser's native viewer inside our page frame (+ Download, "open raw").                                                                                 |
| anything else                       | Name, size, Download.                                                                                                                                   |

**Markdown scope: the basics + what the Odd suite implies, simplified where sensible.**
Wikilinks + md links (respecting reachability), embeds `![[img]]` (with `|width` from
odd-images), `![[note]]` / `![[note#Heading]]` transclusion, callouts incl. Odd Edits'
`> [!note|red rocket]` colour + icon, `==red:…==` / `==red-text:…==`, Odd Comments markers
`[💬id]` **removed**, ` ```gallery ` blocks, `![[x.figma]]` → link, tasks, footnotes,
tags, GFM tables, code blocks **with highlighting** (our tokenizer), `icon:` frontmatter as
the page icon. No math, no Mermaid, no Dataview.

### Folders and downloads

- Folder view: list (name, size, modified); thumbnail **grid** when most files are images.
  `index.md` or `<Folder>.md` rendered above the listing.
- **Download all** (folder or whole share): streamed zip of the source files as-is, cap ~2 GB.
- Single note: Download = the `.md`; second option "with images" = zip of the note + embeds.

## 5. Email access (phase 7)

Magic link: visitor enters their email → if allowed (`allow` list: emails or `*@domain`;
teammates in `.people/` always allowed) the relay mails a one-time sign-in link → cookie
valid ~30 days for that vault. Needs an SMTP account / provider (to decide). Log which email
opened which share. Use an established library for tokens/cookies; don't hand-roll crypto.

## 6. Roadmap

- [x] **Phase 1: multi-vault relay.** `VAULTS_FILE` + per-vault secrets in config; vault name
      validation + reserved names; per-vault token auth (`/api/vaults/:vault/*`), registry
      accepts any vault token; `GET /api/vaults/:vault` status; `/:vault` → 404.
- [x] **Phase 2: pull pipeline** (code done; infra written in blocco-infra, uncommitted; user still to do: secrets, Gitea token + webhook). Vault clones under `/data/vaults/<name>/` (git + LFS, token via
      env `http.extraHeader`); serialized pulls; Gitea webhook with HMAC check; Publish now
      route; clone/pull on startup. Tests with local bare repos. Infra: ConfigMap, secrets,
      bigger PVC, Gitea webhook (user).
- [x] **Phase 3: share format + Odd Share plugin** (built 2026-11-30, not yet tried in Obsidian). `shared/src/shares.ts` (types, parse,
      validate, token generation, path rename, reachability helpers, tested); plugin: share/
      unshare via menus, Shares panel, header button, explorer badge, immediate push of the share
      file, Publish now, Copy/Reset link, vault display name setting.
- [~] **Phase 4: share site v1** (built 2026-11-30, tested in-process; not done: streamed zip
  "Download all", "note with images" zip, render cache by blob hash (renders on each request),
  folder "modified" column). Share resolution (slug-token, expiry, reachable set per
  commit), page frame (header, breadcrumbs, sidebar, light/dark), gone page, md renderer in
  `shared/`, folder view + folder notes, downloads (file, note with images, streamed zip).
- [ ] **Phase 5: other files.** Text (CodeMirror read-only), media frame, xlsx/CSV, figma
      card, html source + sandboxed Run, image grid.
- [ ] **Phase 6: canvas + table viewers.**
- [ ] **Phase 7: email access** (magic link), once an SMTP provider is chosen.
- Presence WebSocket on `/:vault/ws` (same per-vault token): planned in [PRESENCE.md](PRESENCE.md),
  which also adds the vault name + relay connection that Odd Share needs (P0).
