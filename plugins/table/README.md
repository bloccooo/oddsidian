# Odd Tables (`odd-table`)

Small tables of text and links in their own `.table` files, with an Obsidian-looking UI. Not
Bases: Bases organises other notes, this is a standalone table (a task list, a cast list, a
level checklist…). Never meant for big data.

## Using it

- **New table**: Odd Explorer's _New…_ menu, or the
  _New table_ command. It starts with a Name and a Tags column and three empty rows.
- **Cells**: click to edit.
  - _Text_: one line. `**bold**`, `*italic*`, `[[links]]` (typing `[[` suggests files) and
    URLs. Escape cancels.
  - _Long text_: shows one line in the table; clicking opens a small editor over the cell.
    ⌘/Ctrl+Enter, Escape or a click outside saves.
  - _Checkbox_: click to tick.
  - _Tags_: a list of coloured options set per column (like Notion's multi-select). Type to
    search, or type a new name to add it. _One tag per row_ in the column settings makes it a
    single choice.
  - _Date_: a calendar; the × clears it.
  - **Moving while typing**: Enter saves and edits the cell below (Shift+Enter: above), Tab the
    next cell to the right (Shift+Tab: left), wrapping to the next row; checkboxes are skipped.
- **Columns**: **+** adds a Text column at once. Click a column's **type icon** for a small panel:
  name, type, and for tags the options: type them separated by `,` or `;` (or press +),
  double-click one to rename, × deletes it (asks first if rows use it), the coloured dot changes
  its colour (new ones get one automatically). _One tag per row_ asks first if rows have several.
  Click the rest of the header (or its ⋯) for sort, filter, group, insert, delete. Drag a header
  to move it, drag its right edge to resize (double-click the edge to reset). Changing a type
  converts the values (tags ↔ text "A, B", text "yes" → ticked…).
- **Rows**: numbered on the left like a spreadsheet. On hover the number becomes a handle: drag to
  move, click for _Insert above/below_, _Duplicate_, _Delete_ (right-click a row works too). _New row_ at the bottom; when grouped,
  each group has its own, and the new row starts in that group.
- **Sort / Filter / Group** (toolbar): saved in the file, so the **whole team sees the same
  view**. Several sorts (later ones break ties); filters must all match; grouping by tags uses
  each row's first tag (in option order) and shows every option. Rows can't be dragged while
  sorted, and only within their group while grouped.
- **Undo**: ⌘/Ctrl+Z and ⌘/Ctrl+Shift+Z (any change, including sorting and resizing). When a
  teammate's change arrives, earlier steps are forgotten: undoing them would erase that change.

## Comments on cells

With Odd Comments installed, right-click a cell → _Comment on this cell_. Cells with open
comments show a 💬 in their corner (click it to open the thread); clicking the comment in the
Comments panel opens the table and flashes the cell. The thread remembers the row and column ids,
so it follows the cell when rows are sorted or moved.

## File format

One JSON object per line, so git merges teammates' edits to different rows or columns:

```
{"oddTable":1}
{"column":"c4f1a2","name":"Task","type":"text"}
{"column":"c9k2m0","name":"Status","type":"tags","options":[{"id":"o1x8","name":"Todo","color":"blue"}]}
{"row":"r8f2k1","c4f1a2":"Fix [[Player controller]] jitter","c9k2m0":["o1x8"]}
{"view":{"sort":[],"filter":[],"group":null,"widths":{"c4f1a2":320}}}
```

Line order = column order and row order. Rows and columns have stable random ids; empty cells
are left out; tags are stored as option ids (renaming an option touches one line). A file with
sync conflict marks or a damaged line isn't overwritten: the view explains and offers _Open as
text_ (Odd Files).

Types: `text`, `longtext`, `checkbox` (`true`), `tags` (option ids), `date` (`YYYY-MM-DD`).

## Links

Obsidian rewrites links on rename only in notes and canvases, so this plugin rewrites links in
every `.table` file itself when a file or folder is renamed in Obsidian. Links resolve like in
notes (hover preview, ⌘/Ctrl+click for a new tab, unresolved links dimmed). Backlinks and the
graph don't see links inside tables.

## Private APIs

- `app.viewRegistry` (is Odd Files' code view there, for _Open as text_). Guarded.
- `app.plugins.plugins` (through `pluginMethod` / `callPlugins` in `shared/`) to reach Odd
  Comments' `commentOnTableCell`, `tableCellThreads`, `openThread`; it calls our
  `commentsChanged()` and the view's `revealCell()`. Without Odd Comments, no comment items.

Everything else is public API: `TextFileView`, `Menu`, `Modal`/`Setting`, `hover-link`,
Obsidian's suggestion CSS classes for the `[[` list.
