# Odd Sketch (`odd-sketch`)

Put an idea in a note quickly: draw it, or scan it from paper. Desktop only. Plan and progress:
[SKETCH.md](../../SKETCH.md).

Both are in the editor's right-click menu, the command palette and (with Odd Edits) the `/` menu.

## Sketch

A white board with a thin grey border, **16:9** unless you change it (presets or any ratio).
**Insert** (⌘Enter) saves it to the vault's attachment folder and embeds it; it spans the note's
width (Odd Images can still resize it).

- Tools: **V** select, **P** pen, **⇧P** pencil (freehand), **L** line, **A** arrow,
  **R** rectangle, **O** circle, **T** text (Enter places it, Shift+Enter new line, double-click to
  change it).
- Pen: click for a corner, drag for a curve. Click the first point to close the shape; Enter, Esc
  or double-click leaves it open. ⌫ takes back the last point.
- Several shapes: Shift-click, or drag a box over them. **⌘G** groups, **⇧⌘G** ungroups. A click
  selects the whole group; click a shape's name in the list to select it alone.
- Points: double-click (or Enter on) a path, drawing, rectangle or circle, grouped or not. Drag points and curve
  handles (⌥ moves one handle alone), click the line to add a point, double-click a point to switch
  corner / curve, ⌫ deletes. Esc or Enter ends. A rectangle or circle becomes a path once changed.
- Rotate: the knob above the selection, or drag just outside a corner (Shift: 15° steps).
  Rectangles, circles and text keep their angle; for the others the points move.
- Side panel: stroke and fill (the checkbox switches each on or off), width or text size, opacity;
  below, the list of shapes (drag to reorder, hide, delete).
- Shift: straight lines, squares and circles, keep proportions. Arrows nudge, ⌘C ⌘X ⌘V copy, cut and
  paste (also into another sketch), ⌘D duplicates,
  ⌘[ ⌘] reorder, ⌘Z / ⇧⌘Z.
- **Edit again**: pencil button on the picture in a note, or in the file's tab.

The file is a normal `.svg`; the editable shapes are inside it (`<metadata id="odd-sketch">`).
Editing the picture in another app loses nothing there, but Odd Sketch rebuilds the picture from
its own shapes when it saves.

## Scan paper

1. **Camera or file.** **Capture** (Enter or Space) from the camera, or **Use file**, drop or paste
   a picture (HEIC too, on a Mac).
2. **Corners.** They start around the whole photo; drag them onto the sheet.
3. **Adjust.** Levels start from an automatic guess (**Auto** redoes it); drag black, middle and
   white on the histogram. Icons: remove shadows, black and white, rotate, and a white brush to
   erase marks (three sizes, ⌘Z). **Crop** trims the result
   without losing the other changes (Enter confirms).

Saved as `.webp`; the photo isn't kept. The chosen camera is remembered on this computer, the
corners aren't. On a Mac the camera needs a one-time setup: [CAMERA-MAC.md](CAMERA-MAC.md).

## How it works / fragile bits

- Pure, tested: `src/sketch/` (shapes, paths, groups, file format), `src/editor/state.ts` (undo, selection),
  `src/scan/warp.ts` and `levels.ts` (straightening, shadows, levels), `src/note/text.ts`.
- **Live camera doesn't work on macOS**: Obsidian is signed with the microphone permission but not
  `com.apple.security.device.camera`, so the camera starts and no frames arrive (seen with installer
  1.8.10 on macOS 26.1). Only Obsidian can fix it
  ([forum report](https://forum.obsidian.md/t/macos-continuity-camera-is-detected-by-getusermedia-but-delivers-zero-video-frames-in-obsidian/116834)).
  Check with `codesign -d --entitlements - /Applications/Obsidian.app`.
- **Mac helper**: `helper/build.sh` makes `~/Applications/Odd Sketch Camera.app` (needs ffmpeg).
  On a Mac, Scan paper only uses the helper (not Obsidian's camera): revisit if Obsidian gets the
  permission. It must be opened with `open`, so it gets its own camera permission; it streams MJPEG
  into a named pipe and quits when the pipe is removed. The user guide downloads the script from
  `main`, so changing it → raise `CFBundleVersion` and `HELPER_VERSION` in the same commit.
- The pencil button on embedded sketches relies on Obsidian's `.internal-embed` HTML.
