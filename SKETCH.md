# Odd Sketch (`odd-sketch`)

Get an idea into a note quickly: draw it, or scan it from paper. Plan agreed 2026-12-07.

## Sketch

One editor for quick drawing and vector shapes (everything stays editable).

- **Canvas**: white with a thin grey border, **16:9** by default, ratio changeable. Saved at the
  full canvas size (not cropped to the drawing) and shown **full width** in the note.
- **Tools**: select, pencil, line, arrow, rectangle, circle, text. One key each.
- **Style**: stroke, fill, line width, opacity.
- **Hierarchy**: a small list of shapes, top first: select, reorder, hide, delete.
- **Inspector**: edits the selected shapes.
- **Editing**: move, resize, duplicate, delete, nudge, undo / redo, Shift keeps shapes regular.
- **File**: one `.svg` with the editable shapes inside. A normal picture anywhere else.
- **Edit again**: pencil button when hovering the sketch in a note, or in its tab.

Keeping the UI minimal:

- Tool strip floats on the left edge of the canvas, icons only.
- The inspector shows only what applies to the selection (or to what you're about to draw).
- Colours are one swatch each; the palette opens on click.
- The side panel (inspector + hierarchy) can be hidden.

## Scan paper

1. A photo (drop, paste, choose) or the live camera (camera picker, Space captures). On a Mac the live
   camera needs the helper app: see the plugin's README.
2. Drag the four corners onto the paper (crop + straighten). Corners are **not** remembered.
3. Rough automatic levels, then fine-tune **black, midpoint, white** on a histogram.
   **Remove shadows** on / off. Rotate. No presets.
4. Inserted as `.webp`. The raw photo isn't kept.

## Getting to it

Commands **New sketch** / **Scan paper**, the editor's right-click menu, and the `/` menu (Odd Edits).

## Not in the first round

Arrows that stick to shapes, rotation, groups, gradients, drawing on top of a scan, automatic
corner detection, phones (desktop only).

## Progress

First round, 2026-12-07 (odd-sketch 0.1.0, odd-edits 0.1.12):

- [x] Plugin skeleton, settings tab, commands, editor menu
- [x] Sketch: shapes, SVG file format (tested)
- [x] Sketch: editor (tools, canvas, inspector, hierarchy, ratio)
- [x] Sketch: insert full width, edit again from the note and the tab
- [x] Scan: camera, corners with magnifier, straighten (tested)
- [x] Scan: levels and shadow removal (tested)
- [x] `/` menu entries in Odd Edits
- [x] README entries, format, lint, tests, build
- [x] Tried in Obsidian: works well. Fixed in 0.1.1: colour palette cut off at the window's edge.
- [x] Scan: found why the Mac camera shows nothing (Obsidian lacks the camera permission).
      0.1.2 scans from a photo instead.
- [x] Mac helper test: its own camera permission, one photo taken from Obsidian.
- [ ] Scan from a photo, and the live picture through the helper: to try on the MacBook.
- [ ] Later, if the helper proves useful: ship it prebuilt (no ffmpeg) to the team.

Next, if wanted after trying: tune the automatic levels and shadow removal on real photos,
automatic corner detection.
