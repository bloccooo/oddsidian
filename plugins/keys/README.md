# Odd Keys (`odd-keys`)

The keyboard shortcuts most people already know from VS Code, Finder and the like, set up in one
click. A helper, not a rule: **nothing changes until you click Apply**, and what you apply is yours
to change in _Settings → Hotkeys_.

## Settings tab

A table that doubles as the team's cheat sheet: _Key · What it does · Status_, with **Apply** on
each row and **Apply all** above it.

Three sections, by where a key works. ⌘D and ⌘I have a row in two sections: on files they act on
the file, in text they edit.

**Global** (anywhere)

| Key (Mac) | What it does                                     | Command                    |
| --------- | ------------------------------------------------ | -------------------------- |
| ⌘P / ⌘O   | Find a file by name                              | `switcher:open`            |
| ⇧⌘P       | Run a command                                    | `command-palette:open`     |
| ⇧⌘F       | Search all files (starts with the selected text) | `global-search:open`       |
| ⌘N        | New note in the current folder                   | `file-explorer:new-file`   |
| ⇧⌘N       | New folder in the current folder                 | `file-explorer:new-folder` |

**Files** (the file or folder just clicked in the file list, or the open file)

| Key (Mac) | What it does                                            | Command                                      |
| --------- | ------------------------------------------------------- | -------------------------------------------- |
| ↩         | Rename                                                  | always on (Odd Explorer)                     |
| ⌘⌫        | Delete                                                  | always on (Odd Explorer)                     |
| ⌘D        | Duplicate                                               | always on (Odd Explorer)                     |
| ⌘C        | Copy                                                    | always on (Odd Explorer)                     |
| ⌘V        | Paste copied files into the folder                      | always on (Odd Explorer)                     |
| ⌘I        | File info of the open picture, video, audio or 3D model | `odd-files:show-file-info`, shared w/ italic |

**Text** (typing in a note, canvas card or code file)

| Key (Mac) | What it does                                | Command                              |
| --------- | ------------------------------------------- | ------------------------------------ |
| ⌘F        | Find in this file                           | `editor:open-search`                 |
| ⌘D        | Select the next match too (several cursors) | `odd-keys:select-next-match`         |
| ⌥↑ / ⌥↓   | Move line up / down                         | `editor:swap-line-up` / `-down`      |
| ⌥⇧↑ / ⌥⇧↓ | Copy line up / down                         | `odd-keys:copy-line-up` / `-down`    |
| ⌥⌘↑ / ⌥⌘↓ | Add a cursor above / below                  | `editor:add-cursor-above` / `-below` |
| ⌘I        | Italic                                      | built in (Obsidian)                  |

On Windows and Linux ⌘ is Ctrl. The list lives in `src/recommended.ts`.

**Status**: _Applied_ (the command has the key and no other command does), _Not applied_ (with
⚠ when applying takes the key from another command: hover for which), _Needs …_ (the command's
plugin or core plugin is off; Apply hidden), _Always on_ (keys another Odd plugin handles itself), _Built in_ (Obsidian's own, listed for the
cheat sheet).

## Rules

- **Apply** adds the key to the command's own keys (the quick switcher keeps ⌘O) and removes it
  from every other command that had it, so one key does one thing. The removed key is saved as
  "no key" for that command, the same as clearing it in Settings → Hotkeys (Obsidian's ⌘D
  _Delete paragraph_ ends up without a key).
- **Clicked-file keys**: ⌘D, ⌘C and ⌘V act on the file or folder you just clicked in the file
  list (Odd Explorer remembers it until you click elsewhere or type). For ⌘D Odd Explorer puts
  an Obsidian key scope over the hotkeys only during that moment, so _Select the next match too_
  (or Obsidian's _Delete paragraph_) still has ⌘D everywhere else.
- **Shared keys**: ⌘I stays on italic too. Odd Files' _Show file info_ only runs on an open asset
  (pictures, SVG, video, audio, 3D models: `isAsset` in `@oddsidian/shared`) when you're not
  typing; otherwise Obsidian moves on to the next command with the key, italic.
- Hotkeys are personal: Obsidian keeps them in `.obsidian/hotkeys.json`, which the vault doesn't
  commit (`vault-template/.gitignore`). Odd Keys reads and writes them through Obsidian's private
  `app.hotkeyManager` (guarded: if it's missing the tab says so and offers no Apply).
- **Editing commands**: _Select the next match too_ and _Copy line up/down_ are CodeMirror's own
  commands (`selectNextOccurrence`, `copyLineUp/Down`) on the editor under notes and canvas cards.
  Code files (Odd Files) already answer to the same keys through their own keymap.
