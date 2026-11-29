# oddsidian

The team's internal Obsidian plugins plus the **relay** (one deployable for the web side).
See [HANDOFF.md](HANDOFF.md) for the full design and backlog.

```
plugins/manager/    odd-manager: the only plugin committed into the vault; installs the rest
plugins/git-sync/   odd-git-sync: sync / push all / push page, always on main
relay/              Node service (Hono): plugin registry now; share site + presence next
shared/             TS types/helpers shared by plugins and relay (lock file, registry)
vault-template/     .gitignore, .gitattributes (LFS), shared .obsidian settings for the vault
scripts/            build-plugins.mjs: one esbuild build for every plugin
dev/                docker compose for running the relay locally
```

Infra (k8s manifests) lives in [blocco-infra](https://github.com/bloccooo/blocco-infra)
under `kubernetes/oddsidian/` + `oddsidian-application.yaml`.

## Setup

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

CI (`CI Build`) pushes `ghcr.io/bloccooo/oddsidian-relay:sha-xxxxxxx`; deploy by updating
the image tag in `blocco-infra/kubernetes/oddsidian/relay-deployment.yaml`.

## Tests

`pnpm test`. git-sync's tests run real git against a bare remote and two clones
(needs `git` and `git-lfs` installed).

## Status

- [x] Monorepo skeleton, shared build, CI
- [x] git-sync: sync, push all, push page, changed-files view, LFS/git/branch checks,
      clean abort on conflicts + "repair" command
- [ ] git-sync: conflict resolution UI (md line merge, canvas semantic merge, per-file pick)
- [x] Manager: lock file install/update, mobile "desktop only", self-update
- [x] Relay: registry + artifacts
- [ ] Relay: webhook → share site, presence WebSocket, user auth
- [ ] Quick wins (file info, html runner, code viewer, xlsx, gallery, figma, iconizer)…
