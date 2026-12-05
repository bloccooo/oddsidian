# Odd Files (`odd-files`)

Opens more kinds of files inside Obsidian instead of sending you to another app, and shows a
**File info** tab in the right sidebar.

This plugin replaces three older ones: Odd File Views (`odd-file-views`), Odd File Info
(`odd-file-info`) and Odd Spreadsheet Preview (`odd-xlsx`), all listed in
`shared/src/retired.ts`. It keeps their view types (`odd-code`, `odd-xlsx`, `odd-file-info`…), so
open tabs and Odd Explorer's rules still work. While one of them is still on, it keeps its views
and Odd Files steps aside (console warning): remove it in Odd Manager.

## Code and text files

`.ts`, `.js`, `.py`, `.gd`, `.cs`, `.shader`, `.json`, `.yaml`, `.xml`, `.css`, `.tscn`,
`.gitignore`… open in a small code editor: colours, line numbers, search (⌘F / Ctrl+F),
several cursors (⌘/Ctrl-click, ⌘D / Ctrl+D selects the next match, Alt-drag for a column).
Changes save automatically, like notes. No formatting, linting or autocomplete on purpose.

- The **wrap** button (top right) wraps long lines; _Settings → Odd Files → Wrap long lines_
  sets the default for the team.
- CSV files open as a table (see _Spreadsheets_); its **Edit as text** button opens them
  here, with one colour per column. **Show as table** goes back.
- The list of file types is in _Settings → Odd Files_ (shared with the team; restart
  Obsidian after changing it).

## Spreadsheets

`.xlsx`, `.xlsm`, `.xls`, `.ods`, `.csv` and `.tsv` open as a read-only table.

- One tab per sheet at the bottom; hidden sheets are skipped.
- Text can be selected and copied like in a note. The tab's ⋯ menu → **Copy this sheet** copies
  the whole sheet, ready to paste into a note or another spreadsheet.
- Merged cells are kept. Columns are as wide as their text (60–360 px, never narrower than the
  file's width); longer text wraps, wide sheets scroll sideways. Colours and fonts aren't shown.
- ⋯ menu → **Convert to interactive table** (only when Odd Tables is on): every non-empty visible
  sheet becomes a `.table` file next to the original, which is kept (`Budget.table`, or
  `Budget – Sheet2.table` with several sheets; ` 2` added if the name is taken). A dialog first
  lists the files, warns past 1000 rows, and asks whether the first row is column names (on by
  default; empty header cells use the letter). Cells keep the shown text; formulas become results,
  formatting is dropped, empty rows and columns are skipped. Column types are guessed
  (`src/sheet/to-table.ts`): all TRUE/FALSE → checkbox, all dates without a time (or
  `YYYY-MM-DD`) → date, a few short repeated non-number values → one-tag-per-row tags, any
  multi-line cell → long text, else text. The first table opens in a new tab.
- CSV values are shown exactly as written (`007` stays `007`). **Edit as text** opens the CSV
  in the code editor.
- To edit an Excel file, double-click it in the file list (Odd Explorer) or right-click →
  _Open in default app_.
- Very big sheets show the first 5000 rows and 200 columns, fewer rows for wide sheets (at most
  100,000 cells); the bottom line says what was left out.
- Files over 20 MB ask first (**Open anyway** / **Open in its own app**): reading one blocks
  Obsidian for a while. "Opening the spreadsheet…" shows meanwhile.
- A Git LFS placeholder (file not downloaded) or a damaged file shows a plain message with
  **Open in its own app**; the technical reason is in small grey text and the console.

Uses [SheetJS](https://sheetjs.com) 0.20.3 (from its own CDN; the npm `xlsx` package is outdated).

### Heavy viewers load on first use

SheetJS is big, so it's stored as text inside `main.js` and only run the first time a
spreadsheet is opened (`import load from "lazy:xlsx"`, listed under `"oddsidian".lazyLibs` in
`package.json`, packed by `scripts/build-plugins.mjs`, types in `src/lazy-libs.d.ts`). Only for
this plugin's heavy, less common viewers (spreadsheets, 3D); everything else is a normal import.
An entry is a package name (`"xlsx": "xlsx"`) or a local file bundling several imports
(`"three": "./src/model/three-lib.ts"`).
Tests use a normal import instead (`vitest.config.ts` → `test/lazy/`).

## SVG pictures

`.svg` files open as a picture. Click the picture
for its actual size, click again to fit the window. The **code** button opens the SVG in the code
editor, **Show the picture** goes back; saving reloads the picture. The picture is shown as an
image, not inside the page, so scripts or links inside an SVG never run. Double-click in the file
list still opens it in its own app (Odd Explorer).

Obsidian's own image view normally owns `.svg`. This plugin takes it over through Obsidian's
private view registry (`app.viewRegistry` `typeByExtension` / `registerExtensions` /
`unregisterExtensions`, guarded) and gives it back when the plugin is turned off. If that ever
fails, SVGs simply open in Obsidian's image view again.

## 3D models

`.glb`, `.gltf`, `.fbx`, `.obj` (with its `.mtl` and textures), `.stl` and `.dae` open in a 3D
viewer: drag to turn, scroll to zoom, right-drag to move. The **↺** button goes back to the
starting view. If the model has animations, the first one plays, with a pause button. The bottom
line shows triangles, parts and animations. Saving the file in another app reloads it.

- Textures are looked up next to the model even when the file points to the artist's own computer
  (`C:\Users\…\wood.png`), and in a `textures` folder next to it. `.tga` textures work.
- glTF files compressed with Draco or KTX2 can't be opened yet (meshopt can); the view says so.
- A Git LFS placeholder (big file not downloaded) shows a plain message instead of an error.
- Files over 100 MB ask first (**Open anyway** / **Open in its own app**): most loaders block
  Obsidian while they read. A damaged file shows a plain message (reason in grey and the console).
- If three.js (or SheetJS) itself fails to start, the message says so (restart Obsidian or
  reinstall Odd Files) instead of blaming the file (`src/problems.ts`, `startLibrary`).
- `.blend` can't be shown (no viewer reads Blender files): export a `.glb` from Blender.
- Double-click in the file list still opens the file in its own app (Odd Explorer).

three.js 0.187 and its loaders load on first use, like SheetJS (`lazy:three` →
`src/model/three-lib.ts`). One WebGL context per open 3D tab, freed when the tab closes.

## Background behind pictures and 3D models

SVGs, 3D models and Obsidian's own picture tabs (png, jpg, webp…) get a **paint bucket** button at
the top right. It switches the background behind the picture: page colour (default) →
checkerboard → black (with a thin white frame) → white (with a thin black frame), handy for
transparent pictures; the frames make black and white easy to tell from the page colour. The choice applies to every such
tab and is remembered on this device only (local storage). Adding the button to Obsidian's own
picture tabs uses only public APIs (`getLeavesOfType("image")`, `addAction`).

## HTML sketches

`.html` files open as a live page. Saving the file reloads it. The **code** button switches to
the editor, the **play** button back to the page, **Reload** runs it again. The page runs in a locked frame: it can't
reach your files or the rest of Obsidian. Images next to the HTML file load normally.

## Figma links

Use the **New…** button at the top of the file list (Odd Explorer) → **Figma link**, paste the Figma URL. You get a `.figma` file in the
file list with **Open in Figma** and **Copy link** buttons. Click **Load preview** to see Figma's
live preview (it isn't loaded on its own, since it's heavy).
Private files: log in to Figma once inside the preview (or share the file with "anyone with the
link"). Offline, the preview says so with **Try again**, and comes back on its own when the
connection does (`src/figma/frame.ts`). The file is a tiny JSON `{ "name": …, "url": … }`, so it syncs fine with git.

**In a note**, `![[Main menu.figma]]` shows a small card with the name, **Open in Figma**, **Edit**
and **Load preview** (Odd Edits inserts it from the `/` menu: _Figma preview_). Uses Obsidian's
private embed registry (`app.embedRegistry.registerExtension`, guarded): if a future Obsidian
drops it, the link just shows as a plain embed.

## Previews on canvas, in hovers and in notes

Wherever Obsidian shows a file inside something else (a canvas card, the popup when you hover a
link, `![[file]]` in a note), our file types show a small read-only preview instead of a bare name
(`src/embed/previews.ts`):

- **Tables** (`.table`, CSV/TSV, xlsx/xls/ods): the first 8 rows and 8 columns as plain text
  cells. `.table` files are read with Odd Tables' format code, which lives in
  `@oddsidian/shared/table` (`previewTableFile`). Spreadsheets only read their first rows
  (SheetJS `sheetRows`), so big files stay fast; past 3 MB (Excel) or 2 MB (CSV) only the name
  shows. Placeholders and damaged files get the same plain messages as the full views.
- **Code and text**: the first 12 lines, coloured. **HTML** also gets a **Run** button that opens
  the page; clicking its name opens the code.
- **3D models**: a fixed card (cube icon, name, format, size) with **Open 3D view**. Nothing 3D
  runs in previews.
- Longer files end with faint placeholder rows and "120 more rows · Open".

Pictures, audio, video and PDFs use Obsidian's own previews. Same private registry as Figma
links (guarded). Changing the list of code file types needs a restart here too.

## File info

A **File info** tab in the right sidebar describing the open file: type, size, folder, dates;
plus resolution for pictures, length and resolution for videos, length for audio, vertices and
triangles for 3D models (once the model has been opened), and words / links / "linked from" for
notes. Buttons: open in the default app, show in Finder/Explorer, copy the path.

It only shows when asked: click its tab, or the "Show file info" command, which works on an open
asset (pictures, SVG, video, audio, 3D models: `isAsset` in `@oddsidian/shared`) when you're not
typing. It has no key of its own: Odd Keys recommends **⌘I / Ctrl+I**, shared with italic (italic
while typing). Opening a file never switches the sidebar to it.

**Status bar** (bottom right): for asset files only (pictures, SVGs, video, audio, 3D models),
"1920 × 1080 px · 1:15 · 24 MB"; just the file size for 3D models. Hidden for notes, canvases, tables,
code, spreadsheets, PDFs…
