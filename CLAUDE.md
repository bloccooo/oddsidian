# Oddsidian: Claude instructions

Read `README.md` (what exists, conventions, commands) and `HANDOFF.md` + `todo.md` (future work).

## Paths
- Monorepo `~/github/oddsidian` → github.com/bloccooo/oddsidian (public). Push to `main`: CI
  releases every plugin whose `manifest.json` version has no release yet.
- Team vault **cembro** `~/oddsidian/cembro` (Gitea `git.blocco.studio/bloccooo/cembro`, LFS).
  Real team data: no destructive git; the user pushes it.
- Infra `~/github/blocco-infra` (ArgoCD, k3s): oddsidian manifests written, uncommitted; relay
  not deployed. Reference conventions: `~/github/le-castrum`, `~/github/le-castrum-infra`.

## Running things
- Local relay: `pnpm dev-relay` → http://localhost:8787. `TEAM_TOKEN` from envi (tag `oddsidian`,
  the user enters the passphrase). Check:
  `envi exec -- sh -c 'curl -s -H "Authorization: Bearer $TEAM_TOKEN" localhost:8787/api/registry'`
- cembro's relay URL (committed `.obsidian/plugins/odd-manager/data.json`) may be
  `http://localhost:8787` while testing: remind the user to restore
  `https://oddsidian.blocco.studio` before pushing cembro.
- Ship a plugin: bump `manifest.json` version → user commits + pushes → CI release → cembro:
  update Odd Manager first if it changed, reload → **Update all** → push cembro.
- Installer test: `sh install.sh` in a scratch folder under `$TMPDIR`, `ODDSIDIAN_SETTINGS=yes|no`
  (network: github.com, raw.githubusercontent.com, release-assets.githubusercontent.com).

## Checks before handing back
- Always `pnpm format && pnpm lint`. Docs/data-only edits: that's enough.
- Test only changed packages (`pnpm --filter <pkg> test`), plus dependents that import the
  changed code (grep first). No `pnpm test:changed` for `shared/` changes: it runs everything.
- git-sync tests (~5 min) only if git-sync or shared code it imports changed.
- Build only affected plugins: `pnpm build-plugins --only <folder>`.
- Summary: say what was tested, what was skipped, why. Full `pnpm test` only for CI or on request.

## Sandbox (this machine)
- No `.git`/`.idea` creation, local ports, Docker, envi or `gh`: give the user the command.
  Relay and Obsidian can't run here; route tests run in-process. Git test repos under `$TMPDIR`.
- pnpm shim (corepack cache unwritable):
  `COREPACK_HOME=$TMPDIR/corepack npm_config_cache=$TMPDIR/npm-cache npx -y pnpm@10.14.0 --version`
  (allowed_domains: registry.npmjs.org), then `$TMPDIR/bin/pnpm` →
  `node <npx cache>/node_modules/pnpm/bin/pnpm.cjs`, `PATH=$TMPDIR/bin:$PATH`. Rebuild if stale.

## User preferences
- Explain steps the user wants to learn; ask before doing vault setup. Editing the monorepo is fine.
- The user commits and pushes.
- Tidy, modular code. Users are non-technical: plain-language UI text.