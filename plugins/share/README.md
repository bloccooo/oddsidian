# Odd Share (`odd-share`)

Share pages, files and folders with people outside the team (a publisher, a contractor…)
through a secret link on the relay. Design: [SHARE-SITE.md](../../SHARE-SITE.md).

## How it works

- **A share is a named bundle with one link**, saved as one small file in the hidden
  `.shares/` folder: `.shares/<slug>.json` (name, token, paths, optional end date, who made
  it). Synced with git like everything else, so every teammate sees and edits the same shares.
- **Share…** in the right-click menu of a page, file or folder (or several selected items, or
  the command "Share this file…"): pick an existing share or make a new one. The share file is
  **pushed right away** (only that file, through Odd Git Sync), the relay is asked to publish,
  and the link is copied.
- **What visitors see is what's pushed to `main`.** Edit a shared page, then Sync: the relay
  publishes after every push (Odd Git Sync tells Odd Share, which calls "Publish now"; on the
  server the Gitea webhook does it too).
- Folders are shared with everything inside, including what's added later. Hidden files and
  folders (`.comments`, `.people`, `.obsidian`…) never are. Pictures, PDFs and notes embedded
  by a shared page are shown inside it, but can't be browsed on their own.
- **Shares panel** (globe in the left ribbon): every share with its link (copy, open), end
  date, items (× to remove), "Add" for the current page, and ⋯ → Rename / Make a new link
  (the old one stops working) / Stop sharing. Top: "Publish now" and what the relay serves.
- Shared files and folders get a small globe in the file explorer; shared pages a globe in the
  header (click: copy the link).
- Moving or renaming a shared file or folder on this computer updates the shares (pushed with
  the next Sync).

## Settings

- **Relay URL, vault name, team token**: in _Settings → Odd Manager → Relay_ (shared by every
  Odd plugin that uses the relay). Without them, shares are still saved but have no link.
- **Site name** (_Settings → Odd Share_, committed): shown at the top of shared pages.

## For other plugins

- Odd Git Sync's public `oddPushFiles(paths, message)` pushes the share file; Odd Share's
  public `oddPushed()` is called by Odd Git Sync after every push; `oddRelayChanged()` by Odd
  Manager when the relay settings change.
- Share format, link helpers and reachability: `shared/src/shares.ts`; renderer:
  `shared/src/markdown.ts`; site: `relay/src/site/`.

Private APIs used: the vault `raw` event (to notice teammates' share files), the explorer's
`data-path` attributes (badges, via a generated `<style>`), `revealInFolder` of the file
explorer, `app.setting.open/openTabById` (guarded), the plugin registry through
`pluginMethod`/`callPlugins`.
