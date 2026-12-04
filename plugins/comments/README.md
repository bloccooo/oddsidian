# Odd Comments (`odd-comments`)

Notes to teammates that get dealt with and then disappear.

- **Part of a note**: select some text (or just put the cursor on a line), right-click →
  _Add comment_. A small 💬 mark is added after the text; click it to open the conversation.
  In source mode it reads `[💬abc123]`: leave it there, it's the link to the thread. Lines with a
  comment get a yellow edge in the editor.
- **A whole file**: the comment button or the tab's ⋯ menu → _Add comment_ (works for any file:
  pictures, spreadsheets…), or _New comment_ in the Comments panel (on its note view).
- **The comment button** at the top right of every note: when the note has open comments it
  shows 💬 N and opens the Comments panel on that note. Otherwise it adds a comment: on the
  selected text (in the editor) or canvas card, else on the whole note.
- **A canvas card**: right-click the card → _Add comment_. Text cards get the 💬 mark at the end
  of their text; picture/file/link cards are remembered by their id and show a 💬 badge on the
  corner.
- **A spot on a canvas**: right-click empty space → _Add comment here_. A 💬 pin appears there
  (it moves and zooms with the canvas, always the same size on screen); click it to open the
  thread, right-click it to resolve. Nothing is written into the canvas file
  (`"anchor": "point", "x", "y"` in canvas coordinates).
- **A table cell** (Odd Tables): right-click the cell → _Comment on this cell_. The cell shows a 💬
  in its corner; the thread remembers the row and column (`"anchor": "cell", "row", "col"`).
- **Comments panel** (💬 in the left ribbon, or the 💬 N button at the top of a note with open
  comments): by default it shows every unresolved comment in the vault, grouped by file, with a
  reply box (Enter sends, Shift+Enter new line) and ✓ _Resolve_. The line at the top switches to
  the open file's comments only ("Show comments on Combat instead", and back with "Show all
  instead"); the 💬 N button opens that view directly. Click a card to jump to the commented
  spot. On canvases the card doesn't repeat which canvas card the comment is on. Long
  conversations (over 5 messages) show the first one, "N earlier replies" (click to see them),
  and the last 3; opening a conversation from elsewhere shows it whole.
- **Mentions**: type `@` in a new comment or a reply and pick a teammate (Odd Identity profiles; typing
  the full name by hand works too). Their name shows as a coloured pill. For them the mention stays
  **open** until they click **mark as seen** in the reply box of that comment ("Reply or mark as
  seen…", which ticks ✓ every mention of them there), or the comment is resolved. Replying doesn't
  close it. Open mentions are pinned at the top of Odd Activity and counted on the 💬 ribbon
  button. A ✓ after a name in a pill means that person has seen it.
- **Draw on a picture** (png, jpg, webp, gif, bmp, avif opened in Obsidian's picture tab): in the
  _Add comment_ window click **Draw instead**, or **Draw on this file** in the Comments panel. A
  toolbar appears at the bottom of the tab: 6 colours, thickness, pencil / rectangle / circle /
  arrow / text, undo (also Ctrl/Cmd+Z) and clear. Pencil draws freehand; rectangle, circle and
  arrow go from where you press to where you let go; text makes a box where you drag (or click),
  type in it, Enter places it (Shift+Enter new line, Esc drops it), and thickness is its size.
  Add a message if you like (with @ mentions) and **Post**: it's a normal comment thread. Other
  drawings fade while you draw. Esc or Cancel asks before throwing a drawing away; leaving the tab
  asks whether to post it.
- **Drawings show on the picture** while their comment is open, stacked oldest first. The 👁 button
  at the top right of the tab hides them in that tab (they're back when it's reopened). Resolving
  the comment removes its drawing. Comment cards in the panel show a small preview.
- **Resolve** removes the 💬 mark from the note and moves the thread to the resolved list (under
  _Resolved_ in the panel, with _Reopen_). Resolved threads are deleted after a month (checked when
  Obsidian starts).
- **Your name** is asked the first time you comment (prefilled from Git sync's author name if you
  set one there), and saved on this computer only. _Settings → Odd Comments_ to change it.

## Storage

One JSON file per thread, so two people commenting at once never edit the same file:

```
.comments/<id>.json           open threads
.comments/archive/<id>.json   resolved threads (deleted 30 days after resolving)
```

```json
{
  "id": "k3x9qa",
  "path": "Lore/Hero.md",
  "anchor": "marker",
  "quote": "The hero is tall",
  "created": "2026-11-29T10:00:00.000Z",
  "messages": [{ "author": "Alex", "at": "2026-11-29T10:00:00.000Z", "text": "How tall?" }]
}
```

A mention is stored in the text as `<@person-id>` (shown with the person's current name), and each
message also lists them: `"mentions": ["sam-0a1b"]`, plus `"checkedBy": ["sam-0a1b"]` once ticked. Both
are synced, so checks follow you to other computers. Other plugins (Odd Activity) use
`oddComments()` (types in `shared/src/comments.ts`): every thread, my open mentions, check a mention,
open a thread. The plugin calls `commentsChanged()` and `oddCommentThreadOpened(id)` on every plugin.

A thread started with a drawing has `"anchor": "file"` and a `drawing`, written one shape per line
(its message text may be empty):

```json
"drawing": {
  "w": 2048,
  "h": 1536,
  "shapes": [
    {"t":"pen","c":"red","s":0.004,"p":[[0.12,0.3],[0.13,0.31]]},
    {"t":"arrow","c":"blue","s":0.003,"a":[0.9,0.9],"b":[0.7,0.6]},
    {"t":"text","c":"white","s":0.02,"a":[0.5,0.5],"b":[0.8,0.56],"text":"too dark"}
  ]
}
```

`t` is `pen`, `rect`, `ellipse` (inside the box `a`–`b`), `arrow` (from `a` to `b`) or `text` (box `a`–`b`).
Positions are fractions of the picture (x of its width, y of its height), `s` (stroke width or font
size) a fraction of its width, so drawings line up at any size. `w`/`h` are the picture's pixels when
drawn: if its proportions change later (file replaced), the panel says it may not line up.
`c` is one of `red yellow green blue black white`.

`anchor` is `marker` (a `[💬id]` in the text of a note or canvas text card), `node` (a canvas
card, `node` = its id), `cell` (an Odd Tables cell, `row` + `col` ids), `point` (a spot on a
canvas, `x` + `y`) or `file`. `path` is updated when files are renamed in Obsidian. When a file
disappears without a rename event (renamed outside Obsidian, or by a teammate while you were
commenting on it: git shows delete + create), the thread is found again by its 💬 marker, else
through git's rename history (`git log -M --diff-filter=R`, via Odd Git Sync's read-only git;
looked for at startup, when files appear and after a sync brings new commits). If neither finds
it, the card says the file was renamed or deleted. Being a
dot-folder, `.comments/` isn't indexed by Obsidian: the plugin reads it directly and re-checks on
window focus, on file-system events and every 10 s, so teammates' comments show up after a sync.
Git sync labels these files _Comment_ / _Resolved comment_ and writes "update comments" in commit
messages.

## Private APIs used (may break on Obsidian updates)

- The picture tab's DOM (`.image-container` > `img`, view type `image`): the drawing layer is
  placed over that `<img>`. If it changes, drawings don't show (threads still work).

- `editor.cm` (the CodeMirror view behind an editor) to refresh badges when threads change.
- The canvas internals (`view.canvas`, `selection`, `nodes`, `node.setText/setData`,
  `selectOnly`, `zoomToSelection`) and the `canvas:node-menu` event. Guarded: without them, canvas
  comments fall back to whole-file comments.
- Spot comments: `canvas.posFromEvt`, `canvas.canvasEl` (pins are drawn in it), `zoomToBbox`, the
  canvas `--zoom-multiplier` CSS variable (pins and badges keep their size), and Obsidian has no
  event for the empty-space menu: a capture `contextmenu` listener notes the spot and
  `Menu.prototype.showAtMouseEvent/showAtPosition` are wrapped to add the item to the next menu
  (or a menu with just that item is shown). Without `posFromEvt`, the item doesn't appear.
- The vault `raw` event (file-system changes in dot-folders); polling covers it if it goes away.

## Authors

With **Odd Identity** installed, each message is signed with the person's profile: the thread
file keeps the name as written (`author`) plus the profile id (`authorId`; `resolved.byId`), and
the panel shows a round badge with their initial and colour and their _current_ name (so renames
follow). Older messages without an id are matched to a profile by name. Without Odd Identity,
the plugin asks for a plain name the first time, as before.
