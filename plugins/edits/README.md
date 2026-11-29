# Odd Edits (`odd-edits`)

Easier note editing for people who don't want to learn markdown.

## `/` menu

Type `/` at the start of a line (or after a space) and pick a block; keep typing to filter
(`/h1`, `/todo`, `/warn`…):

- Normal text, Heading 1–3, bulleted / numbered list, checkbox, quote: change the current line.
- Callouts (Note, Info, Tip, Success, Question, Warning, Danger, Example): Obsidian's own
  `> [!warning]` callouts.
- Code block, table, divider: replace the line if it's empty, otherwise go below it.
- Footnote: adds `[^1]` and its definition at the end of the note; the cursor jumps there.
- Link to a file, **Figma preview** (`![[x.figma]]`, rendered by Odd File Views), **Gallery**
  (a ` ```gallery ` block, rendered by Odd Gallery; the picker lists folders with pictures).

Not inside code. `a/b` doesn't open it.

## `@` to link a file

Start a word with `@` and type part of a file name; pick one and `@query` becomes a link to it.
With nothing typed, recently opened files come first. Single spaces are fine (`@meeting notes`).
Not in `name@domain.com` or code.

Same thing as Obsidian's own `[[`, quicker to type. The link follows the vault's settings
(_Files and links_: wikilinks or markdown links, shortest or full path), and Obsidian updates it
when the file is renamed.

## Toolbar on selected text

Select text (mouse or keyboard) and a toolbar appears above it: heading level, bold, italic,
strikethrough, code, highlight colour, text colour, link to a file (the selection becomes the
link's text), footnote, callout, and an **Insert** menu (lists, checkbox, quote, code block
around the selection, table, divider, Figma preview, gallery). Bold/italic/… toggle: pressing
again removes them. Works over several lines (each line separately, list and heading markers
left alone).

## Colours

Raw text stays readable, built on Obsidian's `==highlight==`:

```
==red:Deadline moved==        red highlight
==blue-text:optional step==   blue text
==plain highlight==           Obsidian's normal (yellow) highlight
```

Colours: red, orange, yellow, green, cyan, blue, purple, pink, grey (lowercase; the colon must
be followed by text, so `==note: x==` stays a normal highlight). One colour per span: picking a
text colour on a highlighted span replaces the highlight. Shown in the editor (the `red:` part
is hidden in live preview until the cursor is in it) and in reading view. Outside Obsidian
(Gitea…) it's plain `==red:…==`; our share site should render it.

## Settings

Each of `/`, `@` and the toolbar can be turned off (_Settings → Odd Edits_, shared with the team).

## How it works / fragile bits

- Pure, tested: `src/format.ts` (the edits), `src/colors.ts` (colour syntax),
  `src/triggers.ts` (when `/` and `@` open), `src/blocks.ts` (the menu and its search).
- `/` and `@`: Obsidian's `EditorSuggest`. Toolbar and colours: CodeMirror extensions.
- Private API (guarded): `editor.cm` to skip code (syntax node names containing `code`/`math`).
  The colours rely on Obsidian's `.cm-highlight` class in the editor and `<mark>` in reading view.
