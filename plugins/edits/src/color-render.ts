// Shows ==red:words== / ==red-text:words== in colour: in the editor (live preview and source
// mode) and in reading view. The "red:" part is hidden in live preview unless the cursor is
// inside the highlight, like Obsidian hides the == markers.
import { syntaxTree } from "@codemirror/language";
import { type Extension, Prec, type Range } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { editorLivePreviewField, type MarkdownPostProcessor } from "obsidian";
import { type Color, type ColorKind, findHighlights, parsePrefix } from "./colors";

export function colorClass(color: Color, kind: ColorKind): string {
  return `odd-color ${kind === "text" ? "odd-tc" : "odd-hl"}-${color}`;
}

const hidden = Decoration.replace({});
const dimmed = Decoration.mark({ class: "odd-color-prefix" });
const marks = new Map<string, Decoration>();
function markFor(color: Color, kind: ColorKind): Decoration {
  const cls = colorClass(color, kind);
  let d = marks.get(cls);
  if (!d) marks.set(cls, (d = Decoration.mark({ class: cls })));
  return d;
}

function isLivePreview(view: EditorView): boolean {
  try {
    return view.state.field(editorLivePreviewField);
  } catch {
    return false;
  }
}

function inCode(view: EditorView, pos: number): boolean {
  const name = syntaxTree(view.state).resolveInner(pos, 1).name;
  return /code|math/i.test(name);
}

function build(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  const live = isLivePreview(view);
  const sel = view.state.selection.ranges;
  const doc = view.state.doc;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = doc.lineAt(pos);
      if (line.text.includes("==")) {
        for (const span of findHighlights(line.text)) {
          if (!span.prefix) continue;
          const start = line.from + span.from;
          const end = line.from + span.to;
          if (inCode(view, start + 2)) continue;
          const prefixFrom = line.from + span.contentFrom;
          const prefixTo = prefixFrom + span.prefix.length;
          const editing = sel.some((r) => r.from <= end && r.to >= start);
          out.push((live && !editing ? hidden : dimmed).range(prefixFrom, prefixTo));
          out.push(markFor(span.prefix.color, span.prefix.kind).range(prefixTo, line.from + span.contentTo));
        }
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(out, true);
}

const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.startState.field(editorLivePreviewField, false) !== u.state.field(editorLivePreviewField, false)
      ) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations }
);

export const colorEditorExtension: Extension = Prec.high(plugin);

/** Reading view (and embeds, hover previews): <mark>red:words</mark> → coloured mark. */
export const colorPostProcessor: MarkdownPostProcessor = (el) => {
  for (const mark of Array.from(el.querySelectorAll("mark"))) {
    const first = mark.firstChild;
    if (!first || first.nodeType !== Node.TEXT_NODE) continue;
    // "==red:**bold**==": the text node is just "red:", the words follow in an element.
    const text = first.textContent ?? "";
    const prefix = parsePrefix(first.nextSibling && !/\s$/.test(text) ? text + "x" : text);
    if (!prefix) continue;
    first.textContent = text.slice(prefix.length);
    mark.className = `${mark.className} ${colorClass(prefix.color, prefix.kind)}`.trim();
  }
};
