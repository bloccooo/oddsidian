// A small toolbar above selected text in a note: turn into (headings, lists, callout, code…),
// bold, italic, colours, links and footnotes. Shown after the mouse is released (not while
// dragging) or when selecting with the keyboard.
import type { Extension } from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type Editor, Menu, editorInfoField, setIcon } from "obsidian";
import { pickAndLink, runEdit } from "./actions";
import { colorClass } from "./color-render";
import { parsePrefix } from "./colors";
import { BLOCK_TYPES, convertBlock } from "./convert";
import { addFootnote, type ColorStyle, setColor, toggleInline } from "./format";
import type EditsPlugin from "./main";
import { closePopover, colorItems, openPopover, swatchRow } from "./popover";

interface Button {
  icon: string;
  label: string;
  /** Shows a small ▾ next to the icon. */
  more?: boolean;
  run: (ctx: Ctx, button: HTMLElement) => void;
}

interface Ctx {
  plugin: EditsPlugin;
  editor: Editor;
  sourcePath: string;
}

const wrap = (marker: string) => (c: Ctx) => runEdit(c.editor, (d, a, b) => toggleInline(d, a, b, marker));

/** The colour of the ==…== span the selection starts in, if any (to mark it in the picker). */
function currentColor(editor: Editor) {
  const pos = editor.getCursor("from");
  const line = editor.getLine(pos.line);
  const re = /==(?!=)(.+?)==/g;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (pos.ch >= m.index && pos.ch <= m.index + m[0].length) return { prefix: parsePrefix(m[1]!), inSpan: true };
  }
  return { prefix: null, inSpan: false };
}

function colorPicker(c: Ctx, button: HTMLElement) {
  const { prefix, inSpan } = currentColor(c.editor);
  openPopover(button, (el, close) => {
    const apply = (style: ColorStyle) => {
      close();
      runEdit(c.editor, (d, a, b) => setColor(d, a, b, style));
    };
    swatchRow(el, "Text", [
      ...colorItems(
        (col) => colorClass(col, "text"),
        (color) => apply({ color, kind: "text" }),
        prefix?.kind === "text" ? prefix.color : null
      ),
      { cls: "odd-edits-swatch-none", label: "No colour", icon: "eraser", onClick: () => apply("none") }
    ]);
    swatchRow(el, "Highlight", [
      { cls: "odd-edits-swatch-plain", label: "Highlight", active: inSpan && !prefix, onClick: () => apply("plain") },
      ...colorItems(
        (col) => colorClass(col, "highlight"),
        (color) => apply({ color, kind: "highlight" }),
        prefix?.kind === "highlight" ? prefix.color : null
      ),
      { cls: "odd-edits-swatch-none", label: "No highlight", icon: "eraser", onClick: () => apply("none") }
    ]);
  });
}

const BUTTONS: Button[] = [
  {
    icon: "pilcrow",
    label: "Turn into",
    more: true,
    run: (c, button) => {
      const menu = new Menu();
      for (const t of BLOCK_TYPES) {
        menu.addItem((i) =>
          i
            .setTitle(t.title)
            .setIcon(t.icon)
            .onClick(() => runEdit(c.editor, (d, a, b) => convertBlock(d, a, b, t.type)))
        );
      }
      const r = button.getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom + 4 }, button.ownerDocument);
    }
  },
  { icon: "bold", label: "Bold", run: wrap("**") },
  { icon: "italic", label: "Italic", run: wrap("*") },
  { icon: "strikethrough", label: "Strikethrough", run: wrap("~~") },
  { icon: "code", label: "Code", run: wrap("`") },
  { icon: "palette", label: "Colour", more: true, run: colorPicker },
  {
    icon: "link",
    label: "Link to a file",
    run: (c) => {
      const from = c.editor.posToOffset(c.editor.getCursor("from"));
      const to = c.editor.posToOffset(c.editor.getCursor("to"));
      pickAndLink(c.plugin.app, c.editor, c.sourcePath, from, to);
    }
  },
  {
    icon: "superscript",
    label: "Add footnote",
    run: (c) => runEdit(c.editor, (d, _a, b) => addFootnote(d, b))
  }
];

interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** A position that sits horizontally within the editor (bogus ones come back as 0,0 or far off). */
function inside(r: Rect | null, box: DOMRect): boolean {
  if (!r) return false;
  const slack = 8;
  return r.left >= box.left - slack && r.left <= box.right + slack && !(r.left === 0 && r.top === 0);
}

/** The browser's own selection, when it's inside this editor. */
function selectionRange(view: EditorView): Range | null {
  const sel = view.dom.ownerDocument.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return view.contentDOM.contains(range.commonAncestorContainer) ? range : null;
}

function firstRect(range: Range): Rect | null {
  const rects = range.getClientRects();
  return rects.length ? rects[0]! : null;
}

function lastRect(range: Range): Rect | null {
  const rects = range.getClientRects();
  return rects.length ? rects[rects.length - 1]! : null;
}

export function toolbarExtension(plugin: EditsPlugin): Extension {
  return ViewPlugin.fromClass(
    class {
      private el: HTMLElement | null = null;
      private pointerDown = false;
      private readonly doc: Document;
      private readonly onDown = (e: MouseEvent) => {
        if (this.el?.contains(e.target as Node)) return;
        this.pointerDown = this.view.contentDOM.contains(e.target as Node);
        if (this.pointerDown) this.hide();
      };
      private readonly onUp = () => {
        if (!this.pointerDown) return;
        this.pointerDown = false;
        window.setTimeout(() => this.sync(), 0);
      };
      private readonly onScroll = () => this.sync();

      constructor(private readonly view: EditorView) {
        this.doc = view.dom.ownerDocument;
        this.doc.addEventListener("mousedown", this.onDown, true);
        this.doc.addEventListener("mouseup", this.onUp, true);
        view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
      }

      update(u: ViewUpdate) {
        if (u.selectionSet) this.retries = 0;
        if (u.selectionSet || u.docChanged || u.focusChanged || u.geometryChanged) {
          if (!this.pointerDown) this.sync();
        }
      }

      private sync() {
        const sel = this.view.state.selection.main;
        if (!plugin.settings.toolbar || sel.empty || !this.view.hasFocus) {
          this.hide();
          return;
        }
        this.view.requestMeasure({
          read: (view) => {
            const box = view.scrollDOM.getBoundingClientRect();
            // Canvas cards can report an empty editor box (or bogus coordinates) while they're
            // being laid out: everything would land in the top-left corner of the window.
            if (box.width === 0 && box.height === 0) return null;
            let start: Rect | null = view.coordsAtPos(sel.from, 1);
            let end: Rect | null = view.coordsAtPos(sel.to, -1);
            if (!inside(start, box) || !inside(end, box)) {
              const range = selectionRange(view);
              start = range ? firstRect(range) : null;
              end = range ? lastRect(range) : null;
            }
            return { start, end, box };
          },
          write: (m) => {
            if (!m) {
              this.hide();
              this.retrySoon();
              return;
            }
            const { start, end, box } = m;
            // Hidden when the selection start has scrolled out of the editor.
            if (!start || !end || start.top < box.top || start.top > box.bottom) {
              this.hide();
              return;
            }
            this.retries = 0;
            const el = this.show();
            const w = el.offsetWidth;
            const h = el.offsetHeight;
            const win = this.doc.defaultView ?? window;
            let top = start.top - h - 8;
            if (top < Math.max(box.top, 0)) top = end.bottom + 8;
            top = Math.max(8, Math.min(top, win.innerHeight - h - 8));
            const left = Math.max(8, Math.min(start.left, win.innerWidth - w - 8));
            el.style.top = `${Math.round(top)}px`;
            el.style.left = `${Math.round(left)}px`;
          }
        });
      }

      private retries = 0;
      private retryTimer = 0;

      /** The editor wasn't laid out yet: measure again shortly (a few times at most). */
      private retrySoon() {
        if (this.retries >= 5) return;
        this.retries++;
        const win = this.doc.defaultView ?? window;
        win.clearTimeout(this.retryTimer);
        this.retryTimer = win.setTimeout(() => this.sync(), 60);
      }

      private show(): HTMLElement {
        if (this.el) return this.el;
        const el = this.doc.body.createDiv({ cls: "odd-edits-toolbar" });
        // Keep the editor's focus and selection when clicking the toolbar.
        el.addEventListener("mousedown", (e) => e.preventDefault());
        for (const b of BUTTONS) {
          const btn = el.createEl("button", {
            cls: "clickable-icon odd-edits-button",
            attr: { "aria-label": b.label, "data-tooltip-position": "top" }
          });
          setIcon(btn.createSpan({ cls: "odd-edits-button-icon" }), b.icon);
          if (b.more) setIcon(btn.createSpan({ cls: "odd-edits-button-more" }), "chevron-down");
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            const info = this.view.state.field(editorInfoField, false);
            const editor = info?.editor;
            if (!editor) return;
            b.run({ plugin, editor, sourcePath: info.file?.path ?? "" }, btn);
          });
        }
        this.el = el;
        return el;
      }

      private hide() {
        if (this.el) closePopover();
        this.el?.remove();
        this.el = null;
      }

      destroy() {
        (this.doc.defaultView ?? window).clearTimeout(this.retryTimer);
        this.hide();
        this.doc.removeEventListener("mousedown", this.onDown, true);
        this.doc.removeEventListener("mouseup", this.onUp, true);
        this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
      }
    }
  );
}
