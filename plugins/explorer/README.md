# Odd Explorer (`odd-explorer`)

Extras for the file list on the left.

## Hidden files

Obsidian hides everything starting with a dot. The **eye** button at the top of the file list
shows them: `.git`, `.obsidian`, `.gitignore`, `.gitattributes`, `.comments`… (just for you;
teammates keep their own choice; also the _Show or hide hidden files_ command). Text ones open
in the code editor (Odd Files).

Some parts stay hidden because they're huge or change every few seconds (`.git/objects`,
`.git/lfs`, `.obsidian/workspace.json`, `.DS_Store`…). The list is in
_Settings → Odd Explorer_ (shared with the team).

## New files

The **page-with-a-plus** button, first at the top of the file list, opens a menu: **Note**,
**Canvas**, what other plugins add (**Table** from Odd Tables, **Figma link** from Odd Files), and
**Text or code file…** (asks for a name and an extension: `py`, `json`, `gd`…). It takes the place
of Obsidian's **New note** button, which is hidden (⌘N / Ctrl+N and the command still work; the
menu's Note runs that same command).

New files (from this menu, and from Obsidian's own **New folder** button and New note / New folder
commands, so ⌘N / Ctrl+N too) go next to what you last clicked in the file list or last opened:
inside a selected folder, or in the same folder as a selected file. Notes created by clicking a
link still follow Obsidian's _Default location for new notes_ setting.

Other plugins can add entries: a public `newFileKinds(): NewFileKind[]` method on the plugin
(type in `@oddsidian/shared/obsidian`) is picked up each time the menu opens.

## Left bar

Odd Explorer is the only plugin that changes the bar of icons on the far left (beyond adding a
normal icon). It hides Obsidian's own **Create new canvas** (the New… menu does it), **Open quick
switcher** (⌘O) and **Open command palette** (⌘P) icons: three settings, shared with the team.

It also places the other Odd plugins' custom buttons in the bottom group, above vault switcher /
help / settings: Odd Identity's people button (your avatar, who's around). For plugins: a public
`oddRibbonItems(): RibbonItem[]` method (`{ id, order, render(el), onClick(e) }`) and
`callPlugins(app, "oddRibbonChanged")` when it changes (`@oddsidian/shared/ribbon`).
`oddRibbonHost()` tells them whether Odd Explorer is drawing them, so they can fall back to a
normal icon.

## Show the open file

Obsidian's **Auto-reveal current file** button is gone from the file list; it's a setting
instead (_Settings → Odd Explorer → Show the open file in the file list_, on by default, just for
you). When on, opening a file opens its folders in the list and highlights it.

## Opening files

- **Single click** always opens the file inside Obsidian. Files Obsidian can't show (`.psd`,
  `.fbx`, `.zip`…) open a small page with an "Open in its app" button instead of jumping to
  another app.
- **Double-click** a picture, video, PDF, spreadsheet or unknown file to open it in its own app
  (Photoshop, Excel…). Notes, canvases, code and CSV files stay in Obsidian.
- **Enter** right after clicking a file or folder renames it in place, like Finder. (Obsidian
  only does this for a row picked with the arrow keys, or with F2.)
- **⌘⌫** (Delete on Windows/Linux) right after clicking a file or folder deletes it, with
  Obsidian's usual "Delete?" question and trash setting. Hidden files leave the list right away.
- **⌘D / Ctrl+D** right after clicking a file or folder duplicates it next to it (`Name 2`) and
  starts renaming the copy.
- **⌘C / Ctrl+C** right after clicking a file or folder copies it (as a file, so it also pastes
  into Finder / Explorer). Then click a folder and press **⌘V** to paste a copy there; ⌘V right
  away pastes it next to the original.

These keys work even though clicking a note puts the cursor in it: Odd Explorer remembers the
row you clicked (`keys/clicked.ts`) until you click elsewhere or press another key, like typing.
On Windows only one item at a time goes on the system clipboard as a file; if the system
clipboard won't hold it, it's still pasteable in Obsidian while you don't copy anything else.

## Pasting files

Copy files or folders in Finder / Explorer (or in the file list with ⌘C), click a folder in the
file list, press **⌘V / Ctrl+V** (right after clicking a file: into its folder). Or right-click a folder → **Paste files here**. A copied picture (screenshot) is
saved as `Pasted image <date>.png`. Existing files are never overwritten (`name 2.png`).
Pasted files are announced to other plugins (`announceFilesAdded` in `@oddsidian/shared/obsidian`):
Odd Images then turns the pictures into smaller WebP files.

## Page icons

Hover above a note title → **Add icon**, pick an emoji (or the _Set note icon_ command). It's
saved in the note's `icon` property, shown big above the title and before the note name in the
file list. The file name doesn't change, so links and git history stay clean.

## Badges of the other Odd plugins

Odd Explorer is the only plugin that draws in the file list. Other Odd plugins publish badges
for files and folders, shown after the name in a fixed order: Odd Git Sync (A / M / ↑ / ! / ↓,
coloured names), Odd Share (cloud), Odd Presence (teammates' avatars, warning sign). Collapsed
folders show the badges of what's inside (a ● for unsynced changes, teammates' avatars).
Without Odd Explorer those plugins still work, their badges just don't show in the file list.

For plugins: a public `oddExplorerBadges(): ExplorerDecorations` method and
`callPlugins(app, "oddExplorerBadgesChanged")` when it changes (types and merging in
`shared/src/explorer-badges.ts`). Odd Explorer asks every plugin again then.

## Quiet properties

The properties block at the top of notes is shown small and faded until you hover it, and
notes whose only property is the icon show no block at all. Turn it off in the settings. (For no
properties block at all: _Settings → Editor → Properties in document → Hidden_.)

## Fragile bits

Showing hidden files uses a private Obsidian function (`vault.onChange`) and wraps the vault adapter's delete methods (`remove`, `rmdir`, `trashSystem`, `trashLocal`) so deleted hidden files leave the list at once; placing new files (a short-lived
swap of `fileManager.getNewFileParent` and the private `fileManager.createNewFolder` on button clicks and the core New note / New folder
commands, via `app.commands.executeCommand`), hiding left bar icons and Obsidian's New note button (`app.commands.executeCommandById` runs it from the menu), placing the bottom left bar buttons (`.side-dock-settings`) and hiding the
auto-reveal button reads Obsidian's left bar and file list internals; the click handling,
Enter-to-rename (the file list's private `startRenameFile`), icon placement, paste target and badges read the file list's internal HTML (`data-path`,
`.nav-folder.is-collapsed`; badges are re-applied with a MutationObserver). They're guarded and fail
silently, but an Obsidian update can break them.
