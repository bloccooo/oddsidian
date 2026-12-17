# Odd Edits (`odd-edits`)

Easier note editing for people who don't want to learn markdown.

## `/` menu

Type `/` at the start of a line (or after a space) and pick a block; keep typing to filter
(`/h1`, `/todo`, `/pic`…):

- Normal text, Heading 1–3, bulleted / numbered list, checkbox, quote, callout, code block:
  turn the current line (or the quote / callout / code block it's in) into that, the same way
  as the toolbar's **Turn into** (below).
- **Image**: pick a picture from the vault, embedded as `![[picture.png]]`.
- Table, divider: replace the line if it's empty, otherwise go below it.
- Footnote: adds `[^1]` and its definition at the end of the note; the cursor jumps there.
- **Emoji**: opens the computer's own emoji picker at the cursor (macOS, Windows; hidden on
  phones, tablets and Linux, where the keyboard has its own). Electron's `app.showEmojiPanel`
  through `electron.remote` (guarded).
- Link to a file, **Figma preview** (`![[x.figma]]`, rendered by Odd Files), **Gallery**
  (a ` ```gallery ` block, rendered by Odd Gallery; the picker lists folders with pictures).
- **Sketch**, **Scan paper**: open Odd Sketch (only listed when it's on).

Not inside code. `a/b` doesn't open it.

## `@` to link a file

Start a word with `@` and type part of a file name; pick one and `@query` becomes a link to it.
With nothing typed, recently opened files come first. Single spaces are fine (`@meeting notes`).
Not in `name@domain.com` or code.

Same thing as Obsidian's own `[[`, quicker to type. The link follows the vault's settings
(_Files and links_: wikilinks or markdown links, shortest or full path), and Obsidian updates it
when the file is renamed.

## Toolbar on selected text

Select text (mouse or keyboard) and a toolbar appears above it: **Turn into ▾**, bold, italic,
strikethrough, code, **Colour ▾**, link to a file (the selection becomes the link's text),
footnote. Bold/italic/… toggle: pressing again removes them. Over several lines, each line is
done separately (list and heading markers left alone). Not on canvas cards: there it
couldn't be placed next to the text (it ended up in the window's corner).

**Turn into**: normal text, headings 1–3, bulleted / numbered list, checkbox, quote, callout,
code block. The rule:

1. It works on the lines the selection touches; if they're inside a quote, callout or code
   block, on that whole block.
2. What they were is removed first (heading `#`, list and checkbox markers, quote `>`, the
   callout's `[!type]` line, keeping its title as a line, code fences).
3. Headings and lists apply to each line (in Obsidian one line is one paragraph); quote,
   callout and code block wrap all the lines together. Blank lines stay; nested list items keep
   their indent and are numbered per level. Inside code, text is never touched.

A new callout is `> [!note]` with no title: write one after it if you want (otherwise Obsidian
shows "Note").

**Colour**: a popup with two rows of swatches, **Text** and **Highlight** (plus the normal
yellow highlight, and an eraser to remove).

## Callout colour and icon

Hover a callout's title (editor or reading view): a palette button appears on the right. Pick a
colour and an icon; they're stored in the callout's first line, which stays plain markdown:

```
> [!note|red rocket] Launch plan
```

"Default" removes them. Other words there (from themes) are kept.

## Colours

Raw text stays readable, built on Obsidian's `==highlight==`:

```
==red:Deadline moved==        red highlight
==blue-text:optional step==   blue text
==plain highlight==           Obsidian's normal (yellow) highlight
```

Colours: red, orange, yellow, green, cyan, blue, purple, pink, grey (lowercase; the colon must
be followed by text, so `==note: x==` stays a normal highlight). One colour per span: picking a
text colour on a highlighted span replaces the highlight (no text colour + highlight together). Shown in the editor (the `red:` part
is hidden in live preview until the cursor is in it) and in reading view. Outside Obsidian
(Gitea…) it's plain `==red:…==`; our share site should render it.

## Settings

Each of `/`, `@` and the toolbar can be turned off (_Settings → Odd Edits_, shared with the team).

## How it works / fragile bits

- Pure, tested: `src/format.ts` (the edits), `src/convert.ts` (Turn into), `src/colors.ts`
  (colour syntax), `src/callouts.ts` (callout metadata), `src/triggers.ts` (when `/` and `@`
  open), `src/blocks.ts` (the menu and its search).
- Callouts: colours are CSS on `data-callout-metadata`; the icon is swapped and the palette
  button added after Obsidian renders (a post-processor for reading view, a scan after each
  editor update for live preview). Writing back: live preview finds the line with
  `EditorView.findFromDOM` + `posAtDOM`; reading view uses the section's line numbers.
- `/` and `@`: Obsidian's `EditorSuggest`. Toolbar and colours: CodeMirror extensions.
- Private API (guarded): `editor.cm` to skip code (syntax node names containing `code`/`math`).
  The colours rely on Obsidian's `.cm-highlight` class in the editor and `<mark>` in reading view.
