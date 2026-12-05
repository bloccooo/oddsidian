# Odd Share (`odd-share`)

Share pages, files and folders with people outside the team (a publisher, a contractor…)
through a secret link on the relay. Design: [SHARE-SITE.md](../../SHARE-SITE.md).

## How it works

- **A share is a named bundle with one link**, saved as one small file in the hidden
  `.shares/` folder: `.shares/<slug>.json` (name, token, paths, optional end date, who made
  it). Synced with git like everything else, so every teammate sees and edits the same shares.
- **Share this page**: the share button at the top right of every page (or the _Share this file…_
  command; for a folder, right-click it → Share folder…) opens the share dialog: page name (defaults to the file
  name), content (add/remove pages and folders), access ("Anyone with the link", the only
  option for now), temporary share + "Link valid until". Then the share file is **pushed right
  away** (only that file, through Odd Git Sync), the relay publishes, the link is copied.
  If the push fails, a notice says the link won't work until the next Sync, and the share's card
  shows "Not online yet" until it's on the server.
- **Once shared**, the page's button becomes a solid accent cloud: click → the Shares panel,
  scrolled to that share, which flashes. Shared files and folders get the same cloud in the
  file list (drawn by Odd Explorer).
- **What visitors see is what's synced.** Publishing is automatic: after every push (Odd Git
  Sync tells Odd Share, which asks the relay to fetch; on the server the Gitea webhook does it
  too). No manual "Publish" in the panel.
- Folders are shared with everything inside, including what's added later. Hidden files and
  folders (`.comments`, `.people`, `.obsidian`…) never are. Pictures, PDFs and notes embedded
  by a shared page are shown inside it, but can't be browsed on their own.
- **Embeds reach outside the share.** Whatever a shared note embeds (`![[Other note]]`,
  pictures, PDFs) is visible through the link wherever it lives in the vault, even if it was
  never shared, and so is what _that_ embeds, recursively. A ` ```gallery ` block shows
  every picture of the folder it names. Only hidden paths stay out. Known and accepted for now;
  a possible later step is listing "Also visible through embeds" in the share dialog.
- **Shares panel** (cloud in the left ribbon): each share with its link (copy, open), "Link
  works until …" when temporary, and its content (click to open). ⋯ → **Settings** (the same
  dialog, plus **New link**: the current one stops working) or **Delete**.
- Moving or renaming a shared file or folder on this computer updates the shares (pushed with
  the next Sync). Deleting one (here or by a teammate) shows a notice; the panel marks it
  "deleted or moved", and a share with nothing left gets a **Nothing left** pill.

## Settings

- **Relay URL, vault name, team token**: in _Settings → Odd Manager → Relay_ (shared by every
  Odd plugin that uses the relay). Without them, shares are still saved but have no link.
- **Site name** (_Settings → Odd Share_, committed): shown at the top of shared pages.
- **Published version** (_Settings → Odd Share_): which commit the relay serves, with a
  "Trigger share sync" button for troubleshooting.

## For other plugins

- Odd Git Sync's public `oddPushFiles(paths, message)` pushes the share file; Odd Share's
  public `oddPushed()` is called by Odd Git Sync after every push; `oddRelayChanged()` by Odd
  Manager when the relay settings change.
- Share format, link helpers and reachability: `shared/src/shares.ts`; renderer:
  `relay/src/site/markdown.ts`; site: `relay/src/site/`.

Private APIs used: the vault `raw` event (to notice teammates' share files), `revealInFolder` of the file
explorer, `app.setting.open/openTabById` (guarded), the plugin registry through
`pluginMethod`/`callPlugins`.
