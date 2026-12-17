# Odd Images (`odd-images`)

Pictures in notes: resize them by dragging, and keep picture files small.

## Resize by dragging

Hover a picture in a note (editing or reading view): a small handle appears at its bottom-right
corner. Drag it; the width is shown while you drag. On release the width is written into the
link, which Obsidian already understands:

```
![[a.png]]        → ![[a.png|400]]
![Logo](a.png)    → ![Logo|400](a.png)
```

Width only, so the picture keeps its shape. In the editor it's a normal edit (⌘Z undoes it); in
reading view the note file is updated. Not on pictures inside embedded notes, hover previews,
galleries or live-preview tables.

## Smaller pictures (WebP)

Pictures **you add** are saved as WebP: same look, transparency kept, usually several times
smaller. Pictures with a long side over **2560 px** are scaled down. Quality **80**. Both are
in _Settings → Odd Images_ (shared with the team).

- **Paste / drop into a note**: converted before saving, so the note links straight to
  `name.webp`.
- **Drop on the file list or a canvas, a mix of pictures and other files, Odd Explorer's paste**:
  Obsidian saves the file as is, then it's converted and renamed to `.webp`; Obsidian updates
  every link to it. For drops on a canvas or into a note, it first waits (up to 8 s) until the
  new link is saved, so the rename can update it.
- **Already in the vault**: a gallery's ⋯ menu (Odd Gallery; the pictures it shows), a picture
  tab's ⋯ menu, or several files selected in the file list → **Make pictures smaller**. The
  notice counts up ("12 / 400"); asking again while it runs is refused. The summary also says
  how many pictures couldn't be read (not downloaded yet, damaged) or if this device can't make
  WebP.
- Pasting or dropping pictures into a note shows "Adding N pictures…" when it takes more than a
  moment.

Left as they are: **animated** pictures (GIF, APNG, animated WebP: the browser's encoder would
keep only the first frame), **SVG**, **AVIF**, files named `*.raw.<ext>` (`photo.raw.jpg`), and
any picture where WebP wouldn't be smaller. WebP files are only re-encoded when they're too
big. The original isn't kept (git has it if it was ever synced).

Files arriving from a **git pull** are never converted: only files matching something this
person just dropped or pasted (same byte size, within 15 s) or that Odd Explorer announced.

Encoder: the browser's `canvas.toBlob("image/webp")`, no extra download. Obsidian on iPhone/iPad
(Safari) can't make WebP; pictures are then saved unchanged.

## Where added files go

Files added to a note (pictures and anything else: Obsidian's own paste/drop, Odd Images, Odd
Sketch…) go to the **closest folder named like the attachment folder** (_Settings → Files and
links → Default location for new attachments_, "Media" in cembro) in the note's folder or
above it. None found: the one at the vault root, created if needed (Obsidian's normal
behaviour). Taken names get " 1", " 2"… like Obsidian.

Only when that setting is a single folder at the root ("Media"); "same folder as the note",
"./sub" or "A/B" settings are left to Obsidian. Turning Odd Images off puts Obsidian's own
behaviour back.

## How it works / fragile bits

- `src/convert/rules.ts`: which files, target size, animation detection (GIF frames, APNG
  `acTL`, WebP `VP8X`/`ANIM`). Tested.
- `src/resize/links.ts`: finding picture links in a line and writing the width. Tested.
- `src/attachments/folder.ts`: picking the closest Media folder and a free name. Tested.
  `nearest.ts` wraps `app.fileManager.getAvailablePathForAttachment` (public) and the private
  `app.vault.getAvailablePathForAttachments` (guarded), and reads the private
  `vault.getConfig("attachmentFolderPath")`.
- Private APIs (guarded): `editor.cm` (CodeMirror view: drop position, and which link a
  live-preview picture comes from), the plugin registry (`filesAdded()` is called by other
  Odd plugins through `announceFilesAdded`). The resize handle reads Obsidian's HTML classes
  (`.markdown-source-view.is-live-preview`, `.markdown-reading-view`, `.internal-embed`).
- Reading view: a markdown post-processor remembers each rendered section, so a picture is
  matched to the n-th picture link in its section's lines (checked against the file name).
