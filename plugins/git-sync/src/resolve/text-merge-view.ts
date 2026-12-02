// The line-by-line view of a text conflict: the teammate's combined version on the left
// (read-only), the result on the right (editable, starts as mine). Both already contain every
// change that doesn't clash, so the highlighted places are exactly the clashes. Above each one in
// the result: "Use Ada's" / "Keep both" (or "Add Ada's lines" / "Remove yours").
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { MergeView, getChunks } from "@codemirror/merge";
import { type EditorState, type Extension, RangeSetBuilder, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, WidgetType, keymap } from "@codemirror/view";
import { type ClashRange, type DocEdit, keepBothEdit, useTheirsEdit, withLineBreak } from "../git/text-merge";
import type { TextVersions } from "../git/text-merge";

export interface TextMergeOptions {
  versions: TextVersions;
  /** Where the result starts (a saved draft), else my combined version. */
  start?: string;
  /** "Ada's" */
  theirsLabel: string;
  /** The result changed (with the file's own line breaks). */
  onChange: (text: string) => void;
}

export class TextMergeEditor {
  readonly view: MergeView;
  private readonly lineBreak: "\n" | "\r\n";

  constructor(parent: HTMLElement, opts: TextMergeOptions) {
    this.lineBreak = opts.versions.lineBreak;
    const common: Extension = [EditorView.lineWrapping];
    this.view = new MergeView({
      parent,
      a: {
        doc: opts.versions.theirs,
        extensions: [
          common,
          EditorView.editable.of(false),
          EditorView.contentAttributes.of({ "aria-readonly": "true" })
        ]
      },
      b: {
        doc: opts.start ?? opts.versions.mine,
        extensions: [
          common,
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          clashControls(opts.theirsLabel, () => this.view.a.state.doc.toString()),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) opts.onChange(this.content);
          })
        ]
      },
      gutter: true,
      highlightChanges: true,
      collapseUnchanged: { margin: 3, minSize: 6 }
    });
  }

  /** The result, with the file's own line breaks. */
  get content(): string {
    return withLineBreak(this.view.b.state.doc.toString(), this.lineBreak);
  }

  /** Places that still differ from the teammate's version. */
  get differences(): number {
    return this.view.chunks.length;
  }

  get hasFocus(): boolean {
    return this.view.b.hasFocus;
  }

  focus(): void {
    this.view.b.focus();
  }

  destroy(): void {
    this.view.destroy();
  }
}

// ---------------------------------------------------------------- per-clash buttons

/** Block widgets above each clash in the result editor. */
function clashControls(theirsLabel: string, theirsDoc: () => string): Extension {
  const build = (state: EditorState): DecorationSet => {
    const chunks = getChunks(state)?.chunks ?? [];
    const b = new RangeSetBuilder<Decoration>();
    chunks.forEach((c, i) => {
      const at = Math.min(c.fromB, state.doc.length);
      const kind: ClashKind = c.fromB === c.toB ? "theirsOnly" : c.fromA === c.toA ? "mineOnly" : "both";
      b.add(
        at,
        at,
        Decoration.widget({ widget: new ClashWidget(i, kind, theirsLabel, theirsDoc), block: true, side: -1 })
      );
    });
    return b.finish();
  };
  return StateField.define<DecorationSet>({
    create: build,
    update: (deco, tr) =>
      tr.docChanged || getChunks(tr.startState)?.chunks !== getChunks(tr.state)?.chunks ? build(tr.state) : deco,
    provide: (f) => EditorView.decorations.from(f)
  });
}

type ClashKind = "both" | "theirsOnly" | "mineOnly";

class ClashWidget extends WidgetType {
  constructor(
    private readonly index: number,
    private readonly kind: ClashKind,
    private readonly theirsLabel: string,
    private readonly theirsDoc: () => string
  ) {
    super();
  }

  override eq(other: ClashWidget): boolean {
    return other.index === this.index && other.kind === this.kind && other.theirsLabel === this.theirsLabel;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("div");
    el.className = "odd-conflict-clash";
    const label = el.appendChild(document.createElement("span"));
    label.className = "odd-conflict-clash-label";
    label.textContent =
      this.kind === "theirsOnly"
        ? `${this.theirsLabel} lines are missing here`
        : this.kind === "mineOnly"
          ? `Only you have these lines`
          : `Different here`;
    const button = (text: string, hint: string, edit: (a: string, b: string, c: ClashRange) => DocEdit) => {
      const btn = el.appendChild(document.createElement("button"));
      btn.className = "odd-conflict-clash-button";
      btn.textContent = text;
      btn.setAttribute("aria-label", hint);
      btn.onmousedown = (e) => e.preventDefault(); // keep the cursor where it is
      btn.onclick = () => {
        const chunk = this.chunkAt(view, el);
        if (!chunk) return;
        const change = edit(this.theirsDoc(), view.state.doc.toString(), chunk);
        view.dispatch({ changes: change, userEvent: "input" });
      };
    };
    const who = this.theirsLabel;
    if (this.kind === "theirsOnly") {
      button(`Add ${who} lines`, `Put ${who} lines here`, useTheirsEdit);
    } else if (this.kind === "mineOnly") {
      button("Remove yours", `Use ${who} version here: your lines are removed`, useTheirsEdit);
    } else {
      button(`Use ${who}`, `Replace your lines here with ${who}`, useTheirsEdit);
      button("Keep both", `Keep your lines, then ${who} below them`, keepBothEdit);
    }
    return el;
  }

  /** The clash this widget belongs to, found again at click time (the result may have changed). */
  private chunkAt(view: EditorView, el: HTMLElement): ClashRange | null {
    const chunks = getChunks(view.state)?.chunks ?? [];
    let pos: number;
    try {
      pos = view.posAtDOM(el);
    } catch {
      return chunks[this.index] ?? null;
    }
    return chunks.find((c) => Math.min(c.fromB, view.state.doc.length) === pos) ?? chunks[this.index] ?? null;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}
