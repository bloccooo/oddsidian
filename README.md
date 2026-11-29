# oddsidian

Our team's extensions for [Obsidian](https://obsidian.md): sync with git, and more
to come (comments, tables, galleries…), installed and kept up to date automatically.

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

**2. In Obsidian:** open (or reload) the vault, then:

- _Settings → Community plugins_ → turn off **Restricted mode**, check **Odd Manager** is on.
- _Settings → Odd Manager_ → paste the **team token** (ask a teammate).

That's it: the team's plugins install themselves.
If the vault is shared with git, you can push the changes so teammates get this setup too.

## Day to day: syncing with Git sync

- **Sync** (the ↻ button in the left ribbon) does everything: saves your changes, gets
  your teammates' changes, and sends yours. The number on it is how many files aren't
  synced yet; a purple dot means teammates have changes for you.
- The **status bar** (bottom right) tells you about the page you're on:
  ✓ Synced, ● Not synced, ↑ Not pushed yet, ↓ Teammate changes to get.
- Unsynced files are **coloured in the file list** (M = modified, A = new).
- On a page with changes, **Push page changes** (top right) sends only that page.
- Click the status bar for the **sync panel**: every changed file, with _Push_ and
  _Discard_ per file, and a _Vault settings_ section for hidden Obsidian settings.
- If git says your changes clash with a teammate's, nothing is lost: the sync is
  cancelled cleanly and the message tells you which files. Ask a teammate for help.

## What's in this repo

```
plugins/manager/    odd-manager: the only plugin committed into the vault; installs the rest
plugins/git-sync/   odd-git-sync: one Sync button, per-file push/discard, always on main
relay/              Node service (Hono): plugin registry now; share site + presence next
shared/             TS types/helpers shared by plugins and relay (lock file, registry)
vault-template/     .gitignore, .gitattributes (LFS), shared .obsidian settings for the vault
install.sh          the one-liner installer (Odd Manager + vault-template/), served from GitHub
scripts/            build-plugins.mjs (one esbuild build for every plugin), check-installer.mjs
dev/                docker compose for running the relay locally
```

Infra (k8s manifests) lives in [blocco-infra](https://github.com/bloccooo/blocco-infra)
under `kubernetes/oddsidian/` + `oddsidian-application.yaml`.

## Development setup

```sh
nvm use            # node 24
corepack enable    # pnpm 10.14
pnpm install
```

Secrets come from `envi` (tag `oddsidian`, vault "Blocco Vault"):

| Key            | Used by        | What                                                            |
| -------------- | -------------- | --------------------------------------------------------------- |
| `GITHUB_TOKEN` | relay          | Fine-grained PAT, read-only Contents on `bloccooo/oddsidian`    |
| `TEAM_TOKEN`   | relay, plugins | Shared bearer token (≥ 24 chars) teammates paste in odd-manager |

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
- Shared code goes in `shared/` (`@oddsidian/shared`), bundled into each plugin.
- Personal data (names, tokens) goes in `app.saveLocalStorage`, never `data.json`
  (data.json is committed to the vault).

## Releasing plugins

Bump `version` in a plugin's `manifest.json` and push to `main`. The `Plugins` workflow
creates a GitHub release `<id>-<version>` with `manifest.json`, `main.js`, `styles.css`.
The relay lists those releases at `/api/registry` and serves the files, so teammates
need no GitHub access. Then, in the vault, Settings → Odd Manager → **Update all**
bumps `.obsidian/team-plugins.json`; push it and everyone gets the update on next sync.

## Relay

```sh
pnpm dev-relay            # docker compose, http://localhost:8787
pnpm build-relay-image    # same image CI builds
```

| Route                                 | Auth   |                                       |
| ------------------------------------- | ------ | ------------------------------------- |
| `GET /health`                         | –      | liveness                              |
| `GET /api/registry`                   | bearer | `{plugins: {id: {versions, latest}}}` |
| `GET /api/plugins/:id/:version/:file` | bearer | release file, cached on disk          |

To test the manager against it: in the vault, Settings → Odd Manager → relay URL
`http://localhost:8787` + team token. **Set it back to `https://oddsidian.blocco.studio`
before pushing the vault**: the URL lives in the committed `data.json`.

CI (`CI Build`) pushes `ghcr.io/bloccooo/oddsidian-relay:sha-xxxxxxx`; deploy by updating
the image tag in `blocco-infra/kubernetes/oddsidian/relay-deployment.yaml`.

## Installer

`install.sh` downloads the latest `odd-manager-x.y.z` release and the files of
`vault-template/` straight from GitHub (the repo is public; no token needed). Its
`TEMPLATE_FILES` list must match `vault-template/`: `pnpm lint` checks it. Files marked
`missing` (lock file, enabled plugins) are only created, never overwritten. Test a branch
with `ODDSIDIAN_REF=my-branch`.

## Tests

`pnpm test`. git-sync's tests run real git against a bare remote and two clones
(needs `git` and `git-lfs` installed).

## Status

- [x] Monorepo skeleton, shared build, CI
- [x] git-sync: one Sync button + badge, per-file status bar, explorer highlights,
      panel with per-file push/discard and vault-settings section, push-page button,
      LFS/git/branch/identity checks, clean abort on conflicts + "repair" command
- [ ] git-sync: conflict resolution UI (md line merge, canvas semantic merge, per-file pick)
- [x] Manager: lock file install/update, mobile "desktop only", self-update
- [x] One-liner installer
- [x] Relay: registry + artifacts (runs locally; k8s manifests ready, not deployed)
- [ ] Manager: third-party community plugins pinned in the lock file (no plugin drift)
- [ ] Relay: webhook → share site, presence WebSocket, user auth
- [ ] Quick wins (file info, html runner, code viewer, xlsx, gallery, figma, iconizer)…
