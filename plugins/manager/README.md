# Odd Manager (`odd-manager`)

The only Odd plugin committed into the vault. It installs and updates all the others, so
every teammate runs the same plugins at the same versions.

## How it works

- Reads the committed lock file **`.obsidian/team-plugins.json`** (plugin id → pinned
  version). On startup it downloads missing or outdated plugins into
  `.obsidian/plugins/<id>/` (gitignored) and enables them, and disables `odd-*` plugins removed
  from the lock. It only ever touches `odd-*` plugins.
- Settings: a table of team plugins with pin/unpin, **Install now**, **Update all** (bump the
  lock to the latest releases, then install; push the vault so everyone gets them) and a
  self-update button for the manager itself.
- Shows the tested Obsidian version (`TESTED_OBSIDIAN_VERSION` in `shared/`) at the top and
  warns when the running Obsidian differs. Tells mobile users about desktop-only plugins.

## Relay

_Settings → Odd Manager → Relay_:

- **Use relay features** (committed). Off → plugins download straight from GitHub releases
  (the repo is public). An old `data.json` with only `relayUrl` counts as on.
- **Relay URL** and **vault name** (committed; the name must be in the relay's vault list).
- **Team token** (this device only, local storage).
- **Check**: calls `GET /api/vaults/:vault` and shows the served commit.

Other plugins read this connection with `relayConnection(app)` (`@oddsidian/shared/obsidian`)
and are told about changes through `oddRelayChanged()`.

## Private APIs

- `app.plugins.enablePlugin` / `disablePlugin` (non-persistent enable, so
  `community-plugins.json` isn't rewritten on every machine).
