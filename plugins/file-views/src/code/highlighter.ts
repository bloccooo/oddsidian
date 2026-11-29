import type { StreamParser } from "@codemirror/streamparser";
import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { DocTokenizer, tokenClasses } from "./tokenize";

const marks = new Map<string, Decoration>();
function mark(style: string): Decoration {
  let m = marks.get(style);
  if (!m) {
    m = Decoration.mark({ class: tokenClasses(style) });
    marks.set(style, m);
  }
  return m;
}

/** Colours the visible part of the document with a legacy-mode parser (classes styled in styles.css). */
export function streamHighlighter(parser: StreamParser<unknown>) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      private readonly tokenizer: DocTokenizer;

      constructor(view: EditorView) {
        this.tokenizer = new DocTokenizer(parser, view.state.tabSize);
        this.decorations = this.build(view);
      }

      update(u: ViewUpdate) {
        if (u.docChanged) {
          let first = Number.POSITIVE_INFINITY;
          u.changes.iterChangedRanges((fromA) => {
            first = Math.min(first, u.startState.doc.lineAt(fromA).number - 1);
          });
          this.tokenizer.invalidateFrom(first);
        }
        if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view);
      }

      private build(view: EditorView): DecorationSet {
        const doc = view.state.doc;
        const b = new RangeSetBuilder<Decoration>();
        const { from, to } = view.viewport;
        const first = doc.lineAt(from).number - 1;
        const last = doc.lineAt(to).number - 1;
        for (const { line, tokens } of this.tokenizer.lines((i) => doc.line(i + 1).text, first, last)) {
          const start = doc.line(line + 1).from;
          for (const t of tokens) b.add(start + t.from, start + t.to, mark(t.style));
        }
        return b.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}
