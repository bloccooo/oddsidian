// Starting a new thread: on selected text, a whole file, a canvas card or spot, a table cell,
// or a drawing on a picture. Every entry point reports a failed save instead of dropping the
// comment silently.
import { type App, type Editor, FileView, Notice, type TFile, type View } from "obsidian";
import { identityApi } from "@oddsidian/shared/identity";
import { type Author, type Authors, authorFields } from "./author";
import { type CanvasNode, nodeText, selectedNode, setNodeText } from "./canvas";
import { compose } from "./compose";
import { type DrawingOverlays, IMAGE_VIEW_TYPE } from "./drawing/overlay";
import { type Drawing, isDrawable } from "./drawing/shapes";
import { mentionablePeople } from "./mentions";
import { type PanelOptions, showFile } from "./navigate";
import type { ThreadStore } from "./store";
import {
  type CommentMessage,
  type Thread,
  appendMarker,
  encodeMentions,
  makeQuote,
  markerInsertion,
  mentionIds
} from "./thread";

export interface CreateDeps {
  app: App;
  store: ThreadStore;
  authors: Authors;
  drawings: () => DrawingOverlays;
  openPanel: (opts: PanelOptions) => Promise<void>;
}

export class NewThreads {
  constructor(private readonly deps: CreateDeps) {}

  private get app() {
    return this.deps.app;
  }

  /** A marker after the selection (or at the end of the cursor's line), in a note or a canvas text card. */
  commentOnSelection(editor: Editor, file: TFile): Promise<void> {
    return safely(async () => {
      const from = editor.posToOffset(editor.getCursor("from"));
      const to = editor.posToOffset(editor.getCursor("to"));
      const quote = makeQuote(from === to ? editor.getLine(editor.getCursor("to").line) : editor.getSelection());
      // In a canvas, remember which card is being edited, to jump back to it.
      const node = file.extension === "canvas" ? selectedNode(this.app.workspace.getActiveViewOfType(FileView)) : null;

      const first = await this.start("Add comment", quote);
      if (!first) return;
      const thread = this.newThread(file.path, first, {
        anchor: "marker",
        ...(quote ? { quote } : {}),
        ...(node ? { node: node.id } : {})
      });
      await this.deps.store.save(thread);
      // The text may have changed while the box was open: place the marker on the current text.
      const current = editor.getValue();
      const ins = markerInsertion(current, Math.min(from, current.length), Math.min(to, current.length), thread.id);
      editor.replaceRange(ins.insert, editor.offsetToPos(ins.at));
      await this.deps.openPanel({ thread: thread.id });
    });
  }

  commentOnFile(file: TFile): Promise<void> {
    return safely(async () => {
      const first = await this.start(
        file.extension === "md" ? "Comment on this note" : "Comment on this file",
        file.name,
        isDrawable(file.extension)
      );
      if (!first) return;
      if (first.draw) {
        await this.drawOnFile(file, first.text);
        return;
      }
      await this.saveAndShow(this.newThread(file.path, first, { anchor: "file" }));
    });
  }

  /** Opens the picture (if it isn't already) and starts drawing on it; `text` prefills the message. */
  async drawOnFile(file: TFile, text = "") {
    if (!isDrawable(file.extension)) return;
    // Ask who's drawing now, not after the drawing's done.
    if (!(await this.deps.authors.ensure())) return;
    const view = (await showFile(this.app, file, false)).view;
    if (!(view instanceof FileView) || view.getViewType() !== IMAGE_VIEW_TYPE) {
      new Notice("Drawing works on pictures shown in Obsidian's picture tab.");
      return;
    }
    await this.deps.drawings().begin(view, text);
  }

  /** A new thread on a picture, starting with a drawing (and maybe some text). False if not saved. */
  async postDrawing(path: string, drawing: Drawing, text: string): Promise<boolean> {
    let posted = false;
    await safely(async () => {
      const author = await this.deps.authors.ensure();
      if (!author) return;
      await this.saveAndShow(this.newThread(path, { text, ...author }, { anchor: "file", drawing }));
      posted = true;
    });
    return posted;
  }

  /** Text cards get a marker at the end of their text; other cards are remembered by id. */
  commentOnCard(view: View, file: TFile, node: CanvasNode): Promise<void> {
    return safely(async () => {
      const text = nodeText(node);
      const data = (node.getData?.() ?? {}) as { file?: string; url?: string; label?: string };
      const quote =
        text !== null ? makeQuote(text) : makeQuote(data.label ?? data.file?.split("/").pop() ?? data.url ?? "");
      const first = await this.start("Comment on this card", quote);
      if (!first) return;
      const thread = this.newThread(file.path, first, { anchor: "node", node: node.id, ...(quote ? { quote } : {}) });
      if (text !== null && setNodeText(view, node, appendMarker(nodeText(node) ?? text, thread.id))) {
        thread.anchor = "marker";
      }
      await this.saveAndShow(thread);
    });
  }

  /** A comment pinned to a spot of a canvas (not on a card): a 💬 pin there, nothing in the file. */
  commentOnSpot(file: TFile, x: number, y: number): Promise<void> {
    return safely(async () => {
      const first = await this.start("Comment on this spot", undefined);
      if (!first) return;
      await this.saveAndShow(this.newThread(file.path, first, { anchor: "point", x, y }));
    });
  }

  /** For Odd Tables: a comment on one cell of a `.table` file. */
  commentOnTableCell(file: TFile, row: string, col: string, quote: string): Promise<void> {
    return safely(async () => {
      const first = await this.start("Comment on this cell", quote || undefined);
      if (!first) return;
      await this.saveAndShow(
        this.newThread(file.path, first, { anchor: "cell", row, col, ...(quote ? { quote } : {}) })
      );
    });
  }

  /** "@Ada" typed in a box → `<@ada-k3f9>` stored. */
  encode(text: string): string {
    return encodeMentions(text, mentionablePeople(this.app));
  }

  /** The compose box (asking who's writing first if needed); null if cancelled. */
  private async start(
    title: string,
    quote: string | undefined,
    canDraw = false
  ): Promise<({ text: string; draw?: boolean } & Author) | null> {
    const { authors } = this.deps;
    let known = authors.current();
    // With Odd Identity, set up the profile first; without it, the compose window asks a name.
    if (!known && identityApi(this.app)) {
      known = await authors.ensure();
      if (!known) return null;
    }
    const r = await compose(this.app, { title, quote, askName: !known, canDraw });
    if (!r) return null;
    if (r.name) {
      authors.localName = r.name;
      known = { author: r.name };
    }
    return { text: r.text, ...(r.draw ? { draw: true } : {}), ...(known ?? { author: "" }) };
  }

  private newThread(path: string, first: { text: string } & Author, extra: Partial<Thread>): Thread {
    const now = new Date().toISOString();
    return {
      id: this.deps.store.newId(),
      path,
      anchor: "file",
      created: now,
      messages: [withMentions({ ...authorFields(first), at: now, text: this.encode(first.text) })],
      ...extra
    };
  }

  private async saveAndShow(thread: Thread) {
    await this.deps.store.save(thread);
    await this.deps.openPanel({ thread: thread.id });
  }
}

/** Sets `mentions` from the text (the file keeps both, for other plugins). */
export function withMentions(m: CommentMessage): CommentMessage {
  const ids = mentionIds(m.text);
  return ids.length ? { ...m, mentions: ids } : m;
}

/** Runs a comment action; a failure (usually saving the file) is shown, not lost silently. */
async function safely(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    console.error("[odd-comments]", e);
    new Notice(`Couldn't save your comment: ${e instanceof Error ? e.message : String(e)}`, 10_000);
  }
}
