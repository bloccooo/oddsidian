# Odd Identity (`odd-identity`)

Each teammate's **profile**: name, initial, colour, email and GitHub account. The other Odd
plugins use it to show people the same way everywhere: Odd Comments (round badge with the
initial in the person's colour next to each message), Odd Git Sync (name and email saved with
changes) and, later, presence (who has which page open).

## How it works

- **One file per person** in the hidden `.people/` folder: `.people/<id>.json`, e.g.
  `.people/ada-k3f9.json`. Synced with git like everything else, so teammates see each other's
  profiles after a sync. One file each, so two people editing their profiles never conflict.
  The id never changes (renaming yourself keeps your old comments linked to you).
- **Which profile is me** is remembered on each computer (local storage `odd-identity:me`),
  never in the vault.
- **No profile yet** → a warning button (person with a cross) on the left ribbon opens
  "Who are you?": pick your existing profile ("This is me", for a second computer) or create
  one. The fields are prefilled with the name/email already typed in Odd Comments / Odd Git
  Sync. The same form is in _Settings → Odd Identity_, with the team list.
- Teammates' profiles are re-read when Obsidian's private `raw` vault event reports a change
  under `.people/`, on window focus and every 30 s.

## For other plugins

`@oddsidian/shared/identity`, no hard dependency (works when Odd Identity is missing):

- `identityApi(app)` → `{ me(), people(), setUp(), openSettings() }` or null.
- `personDisplay(app, { id, name })` → name, initial, colour (profile by id, else by name,
  else the stored name with a colour derived from it); `renderAvatar(parentEl, display, size)`.
- Implement a public `oddIdentityChanged()` method to redraw when a profile changes.

Private APIs used: the vault `raw` event, `app.setting.open/openTabById` (guarded),
the plugin registry through `pluginMethod`/`callPlugins`.
