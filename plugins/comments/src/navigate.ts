// Opening things: a file in a tab, the commented spot inside it, the Comments panel.
import { type App, MarkdownView, Notice } from "obsidian";
import { COMMENT_THREAD_OPENED } from "@oddsidian/shared/comments";
import { callPlugins, showFile, singleLeaf } from "@oddsidian/shared/obsidian";
import { canvasOf, focusNode, focusPoint } from "./canvas";
import { type Thread, canvasNodeWithMarker, findMarkers } from "./thread";
import { COMMENTS_VIEW_TYPE, CommentsView } from "./view";

/** A just-opened table or canvas draws itself a moment later: wait before scrolling inside it. */
const VIEW_SETTLE_MS = 50;

export interface PanelOptions {
  thread?: string;
  all?: boolean;
}

/** The Comments panel: on one thread, on every open comment, or on the active file's. */
export async function openPanel(app: App, opts: PanelOptions) {
  const leaf = await singleLeaf(app, COMMENTS_VIEW_TYPE);
  if (!leaf) return;
  await app.workspace.revealLeaf(leaf);
  const view = leaf.view;
  if (!(view instanceof CommentsView)) return;
  if (opts.thread) {
    await view.focusThread(opts.thread);
    callPlugins(app, COMMENT_THREAD_OPENED, opts.thread);
  } else if (opts.all) view.showAll();
  else await view.showPage(app.workspace.getActiveFile()?.path ?? null);
}

/** Opens the thread's file and shows the commented spot. `newTab`: not in the current tab. */
export async function jumpTo(app: App, t: Thread, newTab = false) {
  const file = app.vault.getFileByPath(t.path);
  if (!file) {
    new Notice("This file isn't in the vault any more (or isn't synced yet).");
    return;
  }
  const view = (await showFile(app, file, newTab)).view;

  if (view instanceof MarkdownView) {
    const text = view.editor.getValue();
    const m = findMarkers(text).find((x) => x.id === t.id);
    if (!m) return;
    const from = view.editor.offsetToPos(m.from);
    const to = view.editor.offsetToPos(m.to);
    if (view.getMode() === "source") {
      view.editor.setCursor(to);
      view.editor.scrollIntoView({ from, to }, true);
    } else {
      view.setEphemeralState({ line: from.line });
    }
    return;
  }
  if (t.anchor === "cell") {
    // Odd Tables' view shows the cell (public method on the view, if it's a table).
    const reveal = (view as unknown as { revealCell?: unknown }).revealCell;
    if (typeof reveal === "function") window.setTimeout(() => reveal.call(view, t.row, t.col), VIEW_SETTLE_MS);
    return;
  }
  if (canvasOf(view) && t.anchor === "point" && t.x !== undefined && t.y !== undefined) {
    const { x, y } = t;
    window.setTimeout(() => focusPoint(view, x, y, t.id), VIEW_SETTLE_MS);
    return;
  }
  if (canvasOf(view)) {
    const nodeId = t.node ?? canvasNodeWithMarker(await app.vault.cachedRead(file), t.id);
    if (nodeId) window.setTimeout(() => focusNode(view, nodeId), VIEW_SETTLE_MS);
  }
}
