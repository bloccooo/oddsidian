// A small toolbar above selected text in a note: bold, italic, headings, colours, callouts,
// footnotes, links and blocks. Shown after the mouse is released (not while dragging) or when
// selecting with the keyboard.
import type { Extension } from "@codemirror/state";
import { type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { type Editor, Menu, editorInfoField, setIcon } from "obsidian";
import { insertFigma, insertGallery, pickAndLink, runEdit } from "./actions";
import { CALLOUTS } from "./blocks";
import { COLORS, COLOR_LABELS, type ColorKind } from "./colors";
import { colorClass } from "./color-render";
import {
  addFootnote,
  type ColorStyle,
  insertBlock,
  makeCallout,
  setColor,
  setHeading,
  setLinePrefix,
  toggleInline
} from "./format";
import type EditsPlugin from "./main";

interface Button {
  icon: string;
  label: string;
  run: (ctx: Ctx, button: HTMLElement) => void;
}

interface Ctx {
  plugin: EditsPlugin;
  editor: Editor;
  sourcePath: string;
}

const wrap = (marker: string) => (c: Ctx) => runEdit(c.editor, (d, a, b) => toggleInline(d, a, b, marker));

function menuBelow(button: HTMLElement, fill: (menu: Menu) => void) {
  const menu = new Menu();
  fill(menu);
  const r = button.getBoundingClientRect();
  menu.showAtPosition({ x: r.left, y: r.bottom + 4 }, button.ownerDocument);
}

function swatchTitle(doc: Document, label: string, cls: string): DocumentFragment {
  const frag = doc.createDocumentFragment();
  const swatch = frag.createSpan({ cls: `odd-edits-swatch ${cls}`, text: "A" });
  swatch.setAttr("aria-hidden", "true");
  frag.createSpan({ text: label });
  return frag;
}

function colorMenu(kind: ColorKind) {
  return (c: Ctx, button: HTMLElement) =>
    menuBelow(button, (menu) => {
      const apply = (style: ColorStyle) => runEdit(c.editor, (d, a, b) => setColor(d, a, b, style));
      if (kind === "highlight") {
        menu.addItem((i) =>
          i
            .setTitle(swatchTitle(button.ownerDocument, "Highlight", "odd-edits-swatch-plain"))
            .onClick(() => apply("plain"))
        );
      }
      for (const color of COLORS) {
        menu.addItem((i) =>
          i
            .setTitle(swatchTitle(button.ownerDocument, COLOR_LABELS[color], colorClass(color, kind)))
            .onClick(() => apply({ color, kind }))
        );
      }
      menu.addSeparator();
      menu.addItem((i) =>
        i
          .setTitle(kind === "highlight" ? "Remove highlight" : "Remove colour")
          .setIcon("eraser")
          .onClick(() => apply("none"))
      );
    });
}

const BUTTONS: Button[] = [
  {
    icon: "heading",
    label: "Heading",
    run: (c, button) =>
      menuBelow(button, (menu) => {
        const levels: [number, string, string][] = [
          [0, "Normal text", "pilcrow"],
          [1, "Heading 1", "heading-1"],
          [2, "Heading 2", "heading-2"],
          [3, "Heading 3", "heading-3"],
          [4, "Heading 4", "heading-4"]
        ];
        for (const [level, title, icon] of levels) {
          menu.addItem((i) =>
            i
              .setTitle(title)
              .setIcon(icon)
              .onClick(() => runEdit(c.editor, (d, a, b) => setHeading(d, a, b, level)))
          );
        }
      })
  },
  { icon: "bold", label: "Bold", run: wrap("**") },
  { icon: "italic", label: "Italic", run: wrap("*") },
  { icon: "strikethrough", label: "Strikethrough", run: wrap("~~") },
  { icon: "code", label: "Code", run: wrap("`") },
  { icon: "highlighter", label: "Highlight", run: colorMenu("highlight") },
  { icon: "baseline", label: "Text colour", run: colorMenu("text") },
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
  },
  {
    icon: "message-square-quote",
    label: "Callout",
    run: (c, button) =>
      menuBelow(button, (menu) => {
        for (const co of CALLOUTS) {
          menu.addItem((i) =>
            i
              .setTitle(co.title)
              .setIcon(co.icon)
              .onClick(() => runEdit(c.editor, (d, a, b) => makeCallout(d, a, b, co.id)))
          );
        }
      })
  },
  {
    icon: "plus",
    label: "Insert",
    run: (c, button) =>
      menuBelow(button, (menu) => {
        const end = () => c.editor.posToOffset(c.editor.getCursor("to"));
        const add = (title: string, icon: string, fn: () => void) =>
          menu.addItem((i) => i.setTitle(title).setIcon(icon).onClick(fn));
        add("Bulleted list", "list", () => runEdit(c.editor, (d, a, b) => setLinePrefix(d, a, b, "- ")));
        add("Numbered list", "list-ordered", () => runEdit(c.editor, (d, a, b) => setLinePrefix(d, a, b, "1. ")));
        add("Checkbox", "check-square", () => runEdit(c.editor, (d, a, b) => setLinePrefix(d, a, b, "- [ ] ")));
        add("Quote", "quote", () => runEdit(c.editor, (d, a, b) => setLinePrefix(d, a, b, "> ")));
        menu.addSeparator();
        add("Code block", "code", () =>
          runEdit(c.editor, (d, a, b) => {
            const text = d.slice(a, b);
            return {
              changes: [{ from: a, to: b, insert: "```\n" + text + "\n```" }],
              selFrom: a + 4,
              selTo: a + 4 + text.length
            };
          })
        );
        add("Table", "table", () =>
          runEdit(c.editor, (d, _a, b) => insertBlock(d, b, "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |", 2))
        );
        add("Divider", "minus", () => runEdit(c.editor, (d, _a, b) => insertBlock(d, b, "---\n")));
        add("Figma preview", "figma", () => insertFigma(c.plugin.app, c.editor, c.sourcePath, end()));
        add("Gallery", "images", () => insertGallery(c.plugin.app, c.editor, end()));
      })
  }
];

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
            const start = view.coordsAtPos(sel.from, 1);
            const end = view.coordsAtPos(sel.to, -1);
            const box = view.scrollDOM.getBoundingClientRect();
            return { start, end, box };
          },
          write: ({ start, end, box }) => {
            // Hidden when the selection start has scrolled out of the editor.
            if (!start || !end || start.top < box.top || start.top > box.bottom) {
              this.hide();
              return;
            }
            const el = this.show();
            const w = el.offsetWidth;
            const h = el.offsetHeight;
            const win = this.doc.defaultView ?? window;
            let top = start.top - h - 8;
            if (top < box.top) top = end.bottom + 8;
            const left = Math.max(8, Math.min(start.left, win.innerWidth - w - 8));
            el.style.top = `${Math.round(top)}px`;
            el.style.left = `${Math.round(left)}px`;
          }
        });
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
          setIcon(btn, b.icon);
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
        this.el?.remove();
        this.el = null;
      }

      destroy() {
        this.hide();
        this.doc.removeEventListener("mousedown", this.onDown, true);
        this.doc.removeEventListener("mouseup", this.onUp, true);
        this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
      }
    }
  );
}
