# Odd Git Sync (`odd-git-sync`)

Syncs the vault with the team through git, with one button. Desktop only (git CLI).
Always works on `main` / `origin`: no branches, nothing to choose.

## How it works

- **Sync** (ribbon button) = commit everything (a message prompt only if there are changes,
  prefilled with a short summary of what changed, Enter sends) → fetch → rebase → push. The badge counts files not synced
  yet, a purple dot means teammates have changes to get, it spins while busy and turns red on
  error. Teammates' changes are fetched in the background on a timer.
- **Sync panel** (click the status bar, or the _Show sync panel_ command): Sync / Get changes
  (pull only), then sections "Your changes", "Vault settings" (hidden dot-files with readable
  names), "Saved, not pushed yet", "From teammates". Per file: **Push** and **Discard** (asks
  first).
- **Push only this file**: Push in the sync panel, or the command. (Not in menus: the tab's ⋯ menu and
  the file list's right-click menu are kept short.)
- **Status bar** = the current file's state: ✓ Synced, ● Not synced, ↑ Not pushed,
  ↓ Teammate changes, ! Conflict.
- **File list**: unsynced files are coloured with a mark (A / M / ↑ / !), collapsed folders with
  changes inside get a ●, teammates' changes to get a ↓. Drawn by Odd Explorer (needs it).
- **For other plugins**: `oddUnsyncedFiles()` (not committed + not pushed) and an
  `oddSyncStateChanged()` call on every plugin when that list changes (Odd Presence uses it).
- Hidden folders of the other Odd plugins get readable labels and commit messages:
  `.comments/` ("update comments"), `.people/` ("Team profile", "update team profiles"),
  `.shares/` ("Share", "update shares").

## Safety

- Refuses to run without git or git-lfs (otherwise someone commits LFS pointer files), off
  `main`, when the vault isn't the repo root, in a half-finished rebase/merge, or with files
  left mixed with `<<<<<<<` markers (they'd be shared). The sync panel then shows a **Repair**
  banner (same as the **Repair unfinished sync** command).
- **Repair / every git cancel** (`safeAbort`): git's `rebase --abort`/`merge --abort` resets edited
  files, so edits made since (the user kept working, or Obsidian saved during the sync) are
  copied to `.trash/git-sync backup <date>/` first and put back after. `.trash/` is added to
  `.git/info/exclude` if the vault doesn't ignore it. Files mixed after git re-applied unsaved
  edits (autostash clash): the file becomes the teammates' version and the user's is kept next
  to it as "(my unsynced version)", like Keep both.
- Commands that can run Git LFS (rebase, merge, checkout, add, commit…) get the 5-minute network
  timeout, not 60 s. A command killed for time gets a "took too long" message.
- **Discard** is a real deletion: the confirmation says it can't be undone. Nothing is kept.
- Author name/email: from the Odd Identity profile when it has an email, else from settings
  (stored on this device). Passed as `-c user.*` to **every** git call (rebases need it too).
- "Get changes" refuses if teammates changed files you're editing (use Sync instead).
- **Very big files**: before Sync or Push only this file, files over **50 MB** not stored with
  Git LFS (`git check-attr filter`) get a warning suggesting the `*.ext` line to add to
  `.gitattributes`. Push anyway / Cancel. Setting _Warn before sharing very big files_ (shared,
  on by default). Files over **500 MB** (LFS or not) are **refused** before anything is
  committed, every time (also for `oddPushFiles`, no setting): once committed, deleting the file
  wouldn't unblock the push. Moving the file out of the vault is up to the user. Rules in
  `src/large-files.ts`.
- Real conflicts are found **before** touching anything (`git merge-tree`, git ≥ 2.38) and open
  **conflict mode**: an orange bar across the window, syncing paused (Sync / Get changes / Push /
  Discard blocked, background fetch paused, other plugins' pushes queued), and a **Resolve
  conflicts** tab: per file Keep mine / Keep Ada's / Keep both (Ada's saved as a
  "(Ada's version)" copy), or Keep / Delete when one side deleted it. Text files changed on
  both sides can also be **combined line by line**: Ada's version left, the result right
  (editable, starts as yours, already has every change that doesn't clash); above each clash
  _Use Ada's_ / _Keep both_; **Use this version** picks it (editing afterwards asks again;
  a `.table` result must still read as a table, `src/resolve/check.ts`).
  Built with `@codemirror/merge` (bundled; CodeMirror itself comes from Obsidian); the two
  versions come from `git merge-file --ours/--theirs` (`src/git/text-merge.ts`). **Finish sync** combines
  with a merge commit and pushes; files that changed meanwhile are asked again. **Cancel
  everything** forgets the choices; git was never touched. Commands: _Resolve conflicts_,
  _Cancel conflict resolution_. Choices are stored on this device
  and survive a restart. Design: HANDOFF.md §2. With older git: the rebase is aborted cleanly
  and the message lists the files, as before.

## For other plugins

- `oddPushFiles(paths, message)`: commit + push only these files, no prompt (waits if busy;
  in conflict mode it waits until Finish or Cancel).
- `oddSyncPaused()`: true while in conflict mode.
- `oddGitRead(args)`: runs a read-only git command (`log`, `show`, `rev-parse`, `rev-list`,
  `merge-base`, `cat-file`, `config --get`) in the vault and returns `{code, stdout, stderr}`;
  anything else is refused. Odd Activity reads the history with it. See `shared/src/git-sync.ts`.
- After any push, calls `oddPushed()` on every plugin that has it (Odd Share publishes then).
  Both go through `pluginMethod` / `callPlugins` in `shared/`.

## Private APIs

- File list marks: through Odd Explorer (which owns the private file list DOM).
- Conflict mode bar: prepended to `.app-container` (falls back to a fixed bar on `body`).

## Tests

Integration tests run real git against a bare remote and two clones (conflicts, discard,
repair…). They force `user.useConfigOnly` to behave like CI Linux. How long they take: README
"Tests". In the Claude sandbox, test repos must live under `$TMPDIR`.
