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
  self-update banner for the manager itself, shown at the very top of the tab when a newer
  manager is out. **Refresh** keeps the old table on screen until the new one is ready.
- **Retired plugins** (`RETIRED_PLUGINS` in `shared/src/retired.ts`, e.g. `odd-xlsx`, now part
  of Odd File Views) are hidden from the table unless they're still pinned or installed on this
  computer. Then the row says why and has a **Remove** button (unpin, turn off, delete its
  folder). They're never installed again and get turned off on startup. When a plugin folder
  leaves the repo, add it to that list.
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
- `app.plugins.manifests` (installed plugins; an entry is deleted when **Remove** deletes a
  retired plugin's folder, like Obsidian's own uninstall).
