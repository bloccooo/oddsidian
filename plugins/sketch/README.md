# Odd Sketch (`odd-sketch`)

Put an idea in a note quickly: draw it, or scan it from paper. Desktop only. Plan and progress:
[SKETCH.md](../../SKETCH.md).

Both are in the editor's right-click menu, the command palette and (with Odd Edits) the `/` menu.

## Sketch

A white board with a thin grey border, **16:9** unless you change it (presets or any ratio).
**Insert** (⌘Enter) saves it to the vault's attachment folder and embeds it; it spans the note's
width (Odd Images can still resize it).

- Tools: **V** select, **P** pencil, **L** line, **A** arrow, **R** rectangle, **O** circle,
  **T** text (Enter places it, Shift+Enter new line, double-click to change it).
- Side panel: stroke, fill, width or text size, opacity; below, the list of shapes (drag to
  reorder, hide, delete).
- Shift: straight lines, squares and circles, keep proportions. Arrows nudge, ⌘D duplicates,
  ⌘[ ⌘] reorder, ⌘Z / ⇧⌘Z.
- **Edit again**: pencil button on the picture in a note, or in the file's tab.

The file is a normal `.svg`; the editable shapes are inside it (`<metadata id="odd-sketch">`).
Editing the picture in another app loses nothing there, but Odd Sketch rebuilds the picture from
its own shapes when it saves.

## Scan paper

Capture (Space) → drag the four corners onto the sheet → adjust. Levels start from an automatic
guess; drag **black**, **middle** and **white** on the histogram. **Remove shadows** evens out the
light. Saved as `.webp`; the photo isn't kept. The chosen camera is remembered on this computer,
the corners aren't.

## How it works / fragile bits

- Pure, tested: `src/sketch/` (shapes, file format), `src/editor/state.ts` (undo, selection),
  `src/scan/warp.ts` and `levels.ts` (straightening, shadows, levels), `src/note/text.ts`.
- The camera uses the browser's `getUserMedia`; macOS asks once to let Obsidian use it.
- The pencil button on embedded sketches relies on Obsidian's `.internal-embed` HTML.
