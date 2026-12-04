// Comment markers in the editor: a clickable badge in live preview (the raw `[💬id]` comes back
// when the cursor touches it, like other Obsidian syntax), a coloured marker in source mode, and
// a tinted line wherever a comment sits.
import { type EditorState, RangeSetBuilder, StateEffect, type Extension } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { editorLivePreviewField } from "obsidian";
import { type CommentMessage, findMarkers, type Thread } from "./thread";

export interface MarkerHost {
  thread(id: string): Thread | undefined;
  openThread(id: string): void;
  /** The author's current name (from their profile when there is one). */
  authorName(m: CommentMessage): string;
  /** The message text for a tooltip (mentions as "@Name"). */
  plainText(m: CommentMessage): string;
}

/** Dispatched to every editor when threads change, so badges update their counts. */
export const refreshMarkers = StateEffect.define<null>();

/** The badge element, shared by the editor and reading view. */
export function createBadge(host: MarkerHost, id: string): HTMLElement {
  const t = host.thread(id);
  const el = createSpan({ cls: "odd-comment-badge", attr: { "data-comment": id } });
  el.createSpan({ cls: "odd-comment-badge-icon", text: "💬" });
  if (!t) {
    el.addClass("is-missing");
    el.setAttr("aria-label", "This comment isn't here yet (click Sync to get it) or was deleted.");
  } else {
    if (t.resolved) el.addClass("is-resolved");
    if (t.messages.length > 1) el.createSpan({ cls: "odd-comment-badge-count", text: String(t.messages.length) });
    const first = t.messages[0];
    if (first) el.setAttr("aria-label", `${host.authorName(first)}: ${host.plainText(first).slice(0, 200)}`);
  }
  el.addEventListener("mousedown", (e) => {
    // Don't move the cursor into the marker (that would reveal the raw text).
    e.preventDefault();
    e.stopPropagation();
  });
  el.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    host.openThread(id);
  });
  return el;
}

class BadgeWidget extends WidgetType {
  constructor(
    private readonly host: MarkerHost,
    private readonly id: string,
    /** Part of equality, so a changed thread re-renders its badge. */
    private readonly signature: string
  ) {
    super();
  }

  override eq(other: BadgeWidget) {
    return other.id === this.id && other.signature === this.signature;
  }

  override toDOM() {
    return createBadge(this.host, this.id);
  }

  override ignoreEvent() {
    return true;
  }
}

function signature(t: Thread | undefined): string {
  return t ? `${t.messages.length}:${t.resolved ? 1 : 0}:${t.messages[0]?.text.length ?? 0}` : "missing";
}

function livePreview(state: EditorState): boolean {
  try {
    return state.field(editorLivePreviewField);
  } catch {
    return false;
  }
}

export function commentMarkers(host: MarkerHost): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = this.build(view);
      }

      update(u: ViewUpdate) {
        const refreshed = u.transactions.some((tr) => tr.effects.some((e) => e.is(refreshMarkers)));
        const modeChanged = livePreview(u.startState) !== livePreview(u.state);
        if (u.docChanged || u.viewportChanged || u.selectionSet || refreshed || modeChanged || u.focusChanged) {
          this.decorations = this.build(u.view);
        }
      }

      build(view: EditorView): DecorationSet {
        const builder = new RangeSetBuilder<Decoration>();
        const live = livePreview(view.state);
        const sel = view.state.selection;
        const doc = view.state.doc;
        let done = -1; // last line handled: visible ranges can share a line
        for (const { from, to } of view.visibleRanges) {
          let lineStart = Math.max(doc.lineAt(from).from, done + 1);
          while (lineStart <= to) {
            const line = doc.lineAt(lineStart);
            const markers = findMarkers(line.text);
            if (markers.length) {
              builder.add(line.from, line.from, Decoration.line({ class: "odd-comment-line" }));
              for (const m of markers) {
                const a = line.from + m.from;
                const b = line.from + m.to;
                const touched = sel.ranges.some((r) => r.from <= b && r.to >= a);
                const t = host.thread(m.id);
                if (live && !touched) {
                  builder.add(a, b, Decoration.replace({ widget: new BadgeWidget(host, m.id, signature(t)) }));
                } else {
                  builder.add(a, b, Decoration.mark({ class: "odd-comment-marker" }));
                }
              }
            }
            done = line.to;
            if (line.to + 1 > doc.length) break;
            lineStart = line.to + 1;
          }
        }
        return builder.finish();
      }
    },
    { decorations: (v) => v.decorations }
  );
}

/** Pushes a refresh into a CodeMirror view (from `editor.cm`, a long-standing private field). */
export function refreshEditorView(cm: unknown) {
  if (cm instanceof EditorView) cm.dispatch({ effects: refreshMarkers.of(null) });
}
