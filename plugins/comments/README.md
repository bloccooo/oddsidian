# Odd Comments (`odd-comments`)

Notes to teammates that get dealt with and then disappear.

- **Part of a page**: select some text (or just put the cursor on a line), right-click →
  _Add comment_. A small 💬 mark is added after the text; click it to open the conversation.
  In source mode it reads `[💬abc123]`: leave it there, it's the link to the thread. Lines with a
  comment get a yellow edge in the editor.
- **A whole file**: right-click it in the file list → _Add comment_ (works for any file: pictures,
  spreadsheets…), or _Comment on this page_ in the Comments panel.
- **The comment button** at the top right of every page: with text selected (in the editor) or a
  canvas card selected, it comments on that; otherwise it comments on the whole page. When the
  page has open comments it shows 💬 N and opens them instead.
- **A canvas card**: right-click the card → _Add comment_. Text cards get the 💬 mark at the end
  of their text; picture/file/link cards are remembered by their id and show a 💬 badge on the
  corner.
- **A table cell** (Odd Tables): right-click the cell → _Comment on this cell_. The cell shows a 💬
  in its corner; the thread remembers the row and column (`"anchor": "cell", "row", "col"`).
- **Comments panel** (💬 in the left ribbon, or the 💬 N button at the top of a page with open
  comments): _This page_ shows the threads of the open file, in page order, with a reply box
  (Enter sends, Shift+Enter new line) and ✓ _Resolve_. _All open_ shows the same cards for every
  unresolved comment in the vault, grouped by file. Click a card to jump to the commented spot.
- **Mentions**: type `@` in a new comment or a reply and pick a teammate (Odd Identity profiles; typing
  the full name by hand works too). Their name shows as a coloured pill. For them the mention stays
  **open** until they click **✓ Mark as checked** under that message (undoable), or the comment is
  resolved. Replying doesn't close it. Open mentions are listed under **For you** in the panel and
  counted on the 💬 ribbon button (which then opens _For you_). A ✓ after a name in a pill means that
  person checked it.
- **Resolve** removes the 💬 mark from the page and moves the thread to the resolved list (under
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

`anchor` is `marker` (a `[💬id]` in the text of a note or canvas text card), `node` (a canvas
card, `node` = its id), `cell` (an Odd Tables cell, `row` + `col` ids) or `file`. `path` is updated when files are renamed in Obsidian; when a
teammate renamed it (git shows delete + create), the thread is found again by its marker. Being a
dot-folder, `.comments/` isn't indexed by Obsidian: the plugin reads it directly and re-checks on
window focus, on file-system events and every 10 s, so teammates' comments show up after a sync.
Git sync labels these files _Comment_ / _Resolved comment_ and writes "update comments" in commit
messages.

## Private APIs used (may break on Obsidian updates)

- `editor.cm` (the CodeMirror view behind an editor) to refresh badges when threads change.
- The canvas internals (`view.canvas`, `selection`, `nodes`, `node.setText/setData`,
  `selectOnly`, `zoomToSelection`) and the `canvas:node-menu` event. Guarded: without them, canvas
  comments fall back to whole-file comments.
- The vault `raw` event (file-system changes in dot-folders); polling covers it if it goes away.

## Authors

With **Odd Identity** installed, each message is signed with the person's profile: the thread
file keeps the name as written (`author`) plus the profile id (`authorId`; `resolved.byId`), and
the panel shows a round badge with their initial and colour and their _current_ name (so renames
follow). Older messages without an id are matched to a profile by name. Without Odd Identity,
the plugin asks for a plain name the first time, as before.
