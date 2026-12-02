import {
  type App,
  type Editor,
  type EventRef,
  FileView,
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  type View,
  type WorkspaceLeaf,
  debounce,
  setIcon
} from "obsidian";
import {
  type CanvasNode,
  backgroundPoint,
  canvasLeaves,
  canvasOf,
  decorateCanvas,
  focusNode,
  focusPoint,
  renderPins,
  nodeText,
  selectedNode,
  setNodeText
} from "./canvas";
import { COMMENTS_CHANGED, COMMENT_THREAD_OPENED, type CommentsApi } from "@oddsidian/shared/comments";
import { identityApi, personDisplay } from "@oddsidian/shared/identity";
import { callPlugins, settingsHowItWorks, settingsIntro, singleLeaf } from "@oddsidian/shared/obsidian";
import { askName, compose } from "./compose";
import { DrawingOverlays, IMAGE_VIEW_TYPE } from "./drawing/overlay";
import { type Drawing, isDrawable } from "./drawing/shapes";
import { commentMarkers, type MarkerHost, refreshEditorView } from "./editor";
import { refreshRenderedBadges, renderMarkers } from "./reading";
import { type Adapter, ThreadStore } from "./store";
import {
  COMMENTS_DIR,
  appendMarker,
  canvasNodeWithMarker,
  editCanvasNodeText,
  findMarkers,
  encodeMentions,
  makeQuote,
  markerInsertion,
  mentionIds,
  mentionsAsNames,
  openMentions,
  markerRemovalRange,
  markerText,
  removeMarker,
  renamedPath,
  setChecked,
  type CommentMessage,
  type OpenMention,
  type Thread
} from "./thread";
import { mentionablePeople } from "./mentions";
import { COMMENTS_VIEW_TYPE, CommentsView } from "./view";

const AUTHOR_KEY = "odd-comments:author";
/** git-sync already asks for a name: reuse it until the person sets one here. */
const GIT_SYNC_AUTHOR_KEY = "odd-git-sync:authorName";
const RESCAN_MS = 10_000;

/** Who wrote a message: the name as written, plus the Odd Identity profile id when there is one. */
interface Author {
  author: string;
  authorId?: string;
}

interface EditorWithCm {
  cm?: unknown;
}

export default class CommentsPlugin extends Plugin implements MarkerHost {
  store!: ThreadStore;
  private drawings!: DrawingOverlays;
  private headerActions = new Map<FileView, HTMLElement>();
  private ribbon!: HTMLElement;
  private ribbonBadge!: HTMLElement;
  private readonly refreshSoon = debounce(() => this.refreshUi(), 100, true);
  private readonly repairSoon = debounce(() => void this.repairOrphans(), 2000, true);

  override async onload() {
    this.store = new ThreadStore(this.app.vault.adapter as unknown as Adapter);
    this.drawings = new DrawingOverlays({
      app: this.app,
      drawingsFor: (path) =>
        this.store
          .forFile(path)
          .filter((t) => !t.resolved && t.drawing)
          .sort((a, b) => a.created.localeCompare(b.created))
          .map((t) => ({ id: t.id, drawing: t.drawing! })),
      postDrawing: (path, drawing, text) => this.postDrawing(path, drawing, text)
    });
    this.registerView(COMMENTS_VIEW_TYPE, (leaf) => new CommentsView(leaf, this));
    this.addSettingTab(new CommentsSettingTab(this.app, this));

    this.registerEditorExtension(commentMarkers(this));
    this.registerMarkdownPostProcessor((el) => renderMarkers(el, this));

    // With mentions waiting for me, the ribbon shows how many.
    this.ribbon = this.addRibbonIcon("message-square", "Comments", () => void this.openPanel({ all: true }));
    this.ribbon.addClass("odd-comments-ribbon");
    this.ribbonBadge = this.ribbon.createSpan({ cls: "odd-comments-ribbon-badge" });
    this.addCommands();
    this.addMenus();

    this.register(this.store.onChange(() => this.refreshSoon()));
    this.registerEvent(this.app.vault.on("rename", (f, old) => void this.onRename(f.path, old)));
    this.registerEvent(this.app.vault.on("create", () => this.repairSoon()));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.refreshSoon()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.refreshSoon()));

    // Teammates' threads arrive with a git pull, outside Obsidian's index (dot-folder).
    // "raw" is a private vault event fired for every file change, dot-folders included.
    const onRaw = (path: unknown) => {
      if (typeof path === "string" && path.startsWith(`${COMMENTS_DIR}/`)) void this.store.scan();
    };
    const vaultEvents = this.app.vault as unknown as { on(name: string, cb: (p: unknown) => void): EventRef };
    this.registerEvent(vaultEvents.on("raw", onRaw));
    this.registerDomEvent(window, "focus", () => void this.store.scan());
    this.registerInterval(
      window.setInterval(() => {
        void this.store.scan();
        this.decorateCanvases();
      }, RESCAN_MS)
    );

    this.app.workspace.onLayoutReady(() => {
      void (async () => {
        await this.store.scan();
        const removed = await this.store.cleanup();
        if (removed) console.log(`odd-comments: deleted ${removed} resolved comment(s) older than a month`);
        await this.repairOrphans();
        this.refreshUi();
      })();
    });
  }

  override onunload() {
    this.drawings.destroy();
    for (const el of this.headerActions.values()) el.remove();
    this.headerActions.clear();
    for (const el of Array.from(document.querySelectorAll(".odd-comment-node-badge, .odd-comment-pins"))) {
      el.remove();
    }
  }

  // ------------------------------------------------------------ MarkerHost

  thread(id: string): Thread | undefined {
    return this.store.get(id);
  }

  openThread(id: string) {
    void this.openPanel({ thread: id });
  }

  /** The thread's file in a tab (a new one unless it's already open), then the panel on it. */
  async showThread(id: string) {
    const t = this.store.get(id);
    if (!t) return;
    await this.jumpTo(t, true);
    // Other plugins react to the file opening by switching the sidebar (Odd Files shows its File
    // info tab for pictures, PDFs…): let them, then show the panel on top.
    await new Promise((r) => window.setTimeout(r, 150));
    await this.openPanel({ thread: id });
  }

  authorName(m: CommentMessage): string {
    return personDisplay(this.app, { id: m.authorId, name: m.author }).name;
  }

  plainText(m: CommentMessage): string {
    return mentionsAsNames(m.text, (id) => personDisplay(this.app, { id }).name);
  }

  // ------------------------------------------------------------ mentions (public: Odd Activity uses these)

  /** This device's Odd Identity profile id; null without a profile (then nobody can mention you). */
  myId(): string | null {
    return identityApi(this.app)?.me()?.id ?? null;
  }

  /** Mentions of me still waiting for a ✓, oldest first. */
  myOpenMentions(): OpenMention[] {
    const me = this.myId();
    return me ? openMentions(this.store.open(), me) : [];
  }

  /** Ticks (or unticks) ✓ on a message that mentions me. Synced: stored in the thread file. */
  async checkMention(threadId: string, index: number, checked: boolean) {
    const me = this.myId();
    const t = this.store.get(threadId);
    if (!me || !t || !t.messages[index]) return;
    await this.store.save(setChecked(t, index, me, checked));
  }

  /** "Mark as seen" on a thread: ticks ✓ on every message there that mentions me. */
  async markMentionsSeen(threadId: string) {
    const me = this.myId();
    let t = this.store.get(threadId);
    if (!me || !t) return;
    const start = t;
    t.messages.forEach((m, index) => {
      if (mentionIds(m.text).includes(me) && !m.checkedBy?.includes(me)) t = setChecked(t!, index, me, true);
    });
    if (t !== start) await this.store.save(t);
  }

  /** The API other plugins use (Odd Activity): see `@oddsidian/shared/comments`. */
  oddComments(): CommentsApi {
    return {
      threads: () => this.store.all(),
      myOpenMentions: () => this.myOpenMentions(),
      checkMention: (threadId, index, checked) => this.checkMention(threadId, index, checked),
      openThread: (id) => this.openThread(id),
      showThread: (id) => void this.showThread(id)
    };
  }

  /** "@Ada" typed in a box → `<@ada-k3f9>` stored. */
  private encode(text: string): string {
    return encodeMentions(text, mentionablePeople(this.app));
  }

  // ------------------------------------------------------------ identity

  /** Odd Identity calls this when a profile changes: redraw names and badges. */
  oddIdentityChanged() {
    this.refreshSoon();
  }

  /** Name typed in this plugin. Only used when Odd Identity isn't installed. */
  get localName(): string {
    const own = this.app.loadLocalStorage(AUTHOR_KEY) as unknown;
    if (typeof own === "string" && own.trim()) return own.trim();
    const git = this.app.loadLocalStorage(GIT_SYNC_AUTHOR_KEY) as unknown;
    return typeof git === "string" ? git.trim() : "";
  }

  set localName(name: string) {
    this.app.saveLocalStorage(AUTHOR_KEY, name.trim());
  }

  /** The person commenting on this device, or null if we don't know yet. */
  private currentAuthor(): Author | null {
    const api = identityApi(this.app);
    if (api) {
      const me = api.me();
      return me ? { author: me.name, authorId: me.id } : null;
    }
    const name = this.localName;
    return name ? { author: name } : null;
  }

  /** The current author, asking who they are (Odd Identity's setup, else just a name) if needed. */
  private async ensureAuthor(): Promise<Author | null> {
    const known = this.currentAuthor();
    if (known) return known;
    const api = identityApi(this.app);
    if (api) {
      const me = await api.setUp();
      return me ? { author: me.name, authorId: me.id } : null;
    }
    const name = await askName(this.app);
    if (name) this.localName = name;
    return name ? { author: name } : null;
  }

  // ------------------------------------------------------------ commands & menus

  private addCommands() {
    this.addCommand({
      id: "add",
      name: "Add comment on the selection",
      icon: "message-square-plus",
      editorCheckCallback: (checking, editor, info) => {
        if (!info.file) return false;
        if (!checking) void this.commentOnSelection(editor, info.file);
        return true;
      }
    });
    this.addCommand({
      id: "add-file",
      name: "Comment on this file",
      icon: "message-square-plus",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) void this.commentOnFile(file);
        return true;
      }
    });
    this.addCommand({
      id: "add-card",
      name: "Comment on the selected canvas card",
      icon: "message-square-plus",
      checkCallback: (checking) => {
        const view = this.app.workspace.getActiveViewOfType(FileView);
        const node = selectedNode(view);
        if (!view?.file || !node) return false;
        if (!checking) void this.commentOnCard(view, view.file, node);
        return true;
      }
    });
    this.addCommand({ id: "show", name: "Show this page's comments", callback: () => void this.openPanel({}) });
    this.addCommand({
      id: "show-all",
      name: "Show all open comments",
      callback: () => void this.openPanel({ all: true })
    });
  }

  private addMenus() {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, info) => {
        const file = info.file;
        if (!file) return;
        menu.addItem((item) =>
          item
            .setTitle("Add comment")
            .setIcon("message-square-plus")
            .setSection("selection")
            .onClick(() => void this.commentOnSelection(editor, file))
        );
      })
    );
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
        menu.addItem((item) =>
          item
            .setTitle("Add comment")
            .setIcon("message-square-plus")
            .setSection("action")
            .onClick(() => void this.commentOnFile(file))
        );
      })
    );
    // Private canvas event: right-click on a card.
    const ws = this.app.workspace as unknown as {
      on(name: "canvas:node-menu", cb: (menu: Menu, node: CanvasNode) => void): EventRef;
    };
    this.registerEvent(
      ws.on("canvas:node-menu", (menu, node) => {
        const view = this.app.workspace.getActiveViewOfType(FileView);
        if (!view?.file || !canvasOf(view) || typeof node?.id !== "string") return;
        const file = view.file;
        menu.addItem((item) =>
          item
            .setTitle("Add comment")
            .setIcon("message-square-plus")
            .onClick(() => void this.commentOnCard(view, file, node))
        );
      })
    );
    this.hookCanvasBackgroundMenu();
  }

  /** A right-click on empty canvas space, waiting for its menu (Obsidian's, or ours). */
  private pendingSpot: { view: View; file: TFile; x: number; y: number } | null = null;

  /**
   * Right-click on empty canvas space → "Add comment here". There's no Obsidian event for that
   * menu, so: a capture listener notes the spot, and the next menu shown gets the item (if
   * Obsidian shows none, we show one with just our item).
   */
  private hookCanvasBackgroundMenu() {
    const onContextMenu = (e: MouseEvent) => {
      this.pendingSpot = null;
      const target = e.target;
      if (!(target instanceof Node)) return;
      const view = this.app.workspace.getLeavesOfType("canvas").find((l) => l.view.containerEl.contains(target))?.view;
      const file = view instanceof FileView ? view.file : null;
      if (!view || !file) return;
      const p = backgroundPoint(view, e);
      if (!p) return;
      const spot = { view, file, ...p };
      this.pendingSpot = spot;
      window.setTimeout(() => {
        if (this.pendingSpot !== spot) return;
        this.pendingSpot = null;
        const menu = new Menu();
        this.addSpotItem(menu, spot);
        menu.showAtMouseEvent(e);
      }, 30);
    };
    this.registerDomEvent(document, "contextmenu", onContextMenu, { capture: true });
    this.registerEvent(
      this.app.workspace.on("window-open", (w) =>
        this.registerDomEvent(w.doc, "contextmenu", onContextMenu, { capture: true })
      )
    );

    type Show = (this: Menu, ...args: unknown[]) => unknown;
    const proto = Menu.prototype as unknown as Record<string, Show | undefined>;
    const take = (menu: Menu) => {
      const spot = this.pendingSpot;
      if (!spot) return;
      this.pendingSpot = null;
      this.addSpotItem(menu, spot);
    };
    for (const name of ["showAtMouseEvent", "showAtPosition"]) {
      const original = proto[name];
      if (typeof original !== "function") continue;
      const patched: Show = function (...args) {
        take(this);
        return original.apply(this, args);
      };
      proto[name] = patched;
      this.register(() => {
        if (proto[name] === patched) proto[name] = original;
      });
    }
  }

  private addSpotItem(menu: Menu, spot: { view: View; file: TFile; x: number; y: number }) {
    menu.addItem((item) =>
      item
        .setTitle("Add comment here")
        .setIcon("message-square-plus")
        .onClick(() => void this.commentOnSpot(spot.file, spot.x, spot.y))
    );
  }

  // ------------------------------------------------------------ creating threads

  private async startThread(
    title: string,
    quote: string | undefined,
    canDraw = false
  ): Promise<({ text: string; draw?: boolean } & Author) | null> {
    let known = this.currentAuthor();
    // With Odd Identity, set up the profile first; without it, the compose window asks a name.
    if (!known && identityApi(this.app)) {
      known = await this.ensureAuthor();
      if (!known) return null;
    }
    const r = await compose(this.app, { title, quote, askName: !known, canDraw });
    if (!r) return null;
    if (r.name) {
      this.localName = r.name;
      known = { author: r.name };
    }
    return { text: r.text, ...(r.draw ? { draw: true } : {}), ...(known ?? { author: "" }) };
  }

  private newThread(path: string, first: { text: string } & Author, extra: Partial<Thread>): Thread {
    const now = new Date().toISOString();
    return {
      id: this.store.newId(),
      path,
      anchor: "file",
      created: now,
      messages: [withMentions({ ...authorFields(first), at: now, text: this.encode(first.text) })],
      ...extra
    };
  }

  /** A marker after the selection (or at the end of the cursor's line), in a note or a canvas text card. */
  async commentOnSelection(editor: Editor, file: TFile) {
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    const quote = makeQuote(from === to ? editor.getLine(editor.getCursor("to").line) : editor.getSelection());
    // In a canvas, remember which card is being edited, to jump back to it.
    const node = file.extension === "canvas" ? selectedNode(this.app.workspace.getActiveViewOfType(FileView)) : null;

    const first = await this.startThread("Add comment", quote);
    if (!first) return;
    const thread = this.newThread(file.path, first, {
      anchor: "marker",
      ...(quote ? { quote } : {}),
      ...(node ? { node: node.id } : {})
    });
    await this.store.save(thread);
    // The text may have changed while the box was open: place the marker on the current text.
    const current = editor.getValue();
    const ins = markerInsertion(current, Math.min(from, current.length), Math.min(to, current.length), thread.id);
    editor.replaceRange(ins.insert, editor.offsetToPos(ins.at));
    await this.openPanel({ thread: thread.id });
  }

  async commentOnFile(file: TFile) {
    const first = await this.startThread(
      file.extension === "md" ? "Comment on this page" : "Comment on this file",
      file.name,
      isDrawable(file.extension)
    );
    if (!first) return;
    if (first.draw) {
      await this.drawOnFile(file, first.text);
      return;
    }
    const thread = this.newThread(file.path, first, { anchor: "file" });
    await this.store.save(thread);
    await this.openPanel({ thread: thread.id });
  }

  /** Opens the picture (if it isn't already) and starts drawing on it; `text` prefills the message. */
  async drawOnFile(file: TFile, text = "") {
    if (!isDrawable(file.extension)) return;
    // Ask who's drawing now, not after the drawing's done.
    if (!(await this.ensureAuthor())) return;
    let leaf = this.leafShowing(file);
    if (!leaf) {
      leaf = this.app.workspace.getLeaf(false);
      await leaf.openFile(file);
    }
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    await this.app.workspace.revealLeaf(leaf);
    const view = leaf.view;
    if (!(view instanceof FileView) || view.getViewType() !== IMAGE_VIEW_TYPE) {
      new Notice("Drawing works on pictures shown in Obsidian's picture tab.");
      return;
    }
    await this.drawings.begin(view, text);
  }

  /** A new thread on a picture, starting with a drawing (and maybe some text). */
  private async postDrawing(path: string, drawing: Drawing, text: string): Promise<boolean> {
    const author = await this.ensureAuthor();
    if (!author) return false;
    const thread = this.newThread(path, { text, ...author }, { anchor: "file", drawing });
    await this.store.save(thread);
    await this.openPanel({ thread: thread.id });
    return true;
  }

  /** Text cards get a marker at the end of their text; other cards are remembered by id. */
  async commentOnCard(view: View, file: TFile, node: CanvasNode) {
    const text = nodeText(node);
    const data = (node.getData?.() ?? {}) as { file?: string; url?: string; label?: string };
    const quote =
      text !== null ? makeQuote(text) : makeQuote(data.label ?? data.file?.split("/").pop() ?? data.url ?? "");
    const first = await this.startThread("Comment on this card", quote);
    if (!first) return;
    const thread = this.newThread(file.path, first, { anchor: "node", node: node.id, ...(quote ? { quote } : {}) });
    if (text !== null && setNodeText(view, node, appendMarker(nodeText(node) ?? text, thread.id))) {
      thread.anchor = "marker";
    }
    await this.store.save(thread);
    await this.openPanel({ thread: thread.id });
  }

  /** A comment pinned to a spot of a canvas (not on a card): a 💬 pin there, nothing in the file. */
  async commentOnSpot(file: TFile, x: number, y: number) {
    const first = await this.startThread("Comment on this spot", undefined);
    if (!first) return;
    const thread = this.newThread(file.path, first, { anchor: "point", x, y });
    await this.store.save(thread);
    await this.openPanel({ thread: thread.id });
  }

  /** Public, for Odd Tables: a comment on one cell of a `.table` file. */
  async commentOnTableCell(file: TFile, row: string, col: string, quote: string) {
    const first = await this.startThread("Comment on this cell", quote || undefined);
    if (!first) return;
    const thread = this.newThread(file.path, first, { anchor: "cell", row, col, ...(quote ? { quote } : {}) });
    await this.store.save(thread);
    await this.openPanel({ thread: thread.id });
  }

  /** Public, for Odd Tables: the open comments on cells of a table file. */
  tableCellThreads(path: string): { id: string; row: string; col: string }[] {
    return this.store
      .forFile(path)
      .filter((t) => !t.resolved && t.anchor === "cell" && t.row && t.col)
      .map((t) => ({ id: t.id, row: t.row!, col: t.col! }));
  }

  // ------------------------------------------------------------ replying, resolving

  async reply(id: string, text: string): Promise<boolean> {
    const t = this.store.get(id);
    if (!t) return false;
    const author = await this.ensureAuthor();
    if (!author) return false;
    const message = withMentions({ ...authorFields(author), at: new Date().toISOString(), text: this.encode(text) });
    const next: Thread = { ...t, messages: [...t.messages, message] };
    await this.store.save(next);
    return true;
  }

  async resolve(id: string) {
    const t = this.store.get(id);
    if (!t || t.resolved) return;
    const by = this.currentAuthor();
    try {
      await this.removeMarkerFromFile(t);
    } catch (e) {
      new Notice(`Couldn't remove the comment mark from ${t.path}: ${e instanceof Error ? e.message : String(e)}`);
    }
    // The mark is gone, so a reopened thread is about the whole file (or its canvas card).
    const anchor = t.anchor === "marker" ? (t.node ? "node" : "file") : t.anchor;
    await this.store.save({
      ...t,
      anchor,
      resolved: {
        by: by?.author ?? "",
        ...(by?.authorId ? { byId: by.authorId } : {}),
        at: new Date().toISOString()
      }
    });
  }

  async reopen(id: string) {
    const t = this.store.get(id);
    if (!t?.resolved) return;
    const next = { ...t };
    delete next.resolved;
    await this.store.save(next);
  }

  private async removeMarkerFromFile(t: Thread) {
    if (t.anchor !== "marker") return;
    const file = this.app.vault.getFileByPath(t.path);
    if (!file) return;
    if (file.extension === "md") {
      // Through the open editor when there is one (keeps undo and the cursor).
      for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
        const view = leaf.view;
        if (!(view instanceof MarkdownView) || view.file !== file) continue;
        const r = markerRemovalRange(view.editor.getValue(), t.id);
        if (r) view.editor.replaceRange("", view.editor.offsetToPos(r.from), view.editor.offsetToPos(r.to));
        return;
      }
      await this.app.vault.process(file, (s) => removeMarker(s, t.id));
    } else if (file.extension === "canvas") {
      for (const leaf of canvasLeaves(this.app.workspace.getLeavesOfType("canvas"), file.path)) {
        const canvas = canvasOf(leaf.view);
        for (const node of canvas?.nodes?.values() ?? []) {
          const text = nodeText(node);
          if (text?.includes(markerText(t.id)) && setNodeText(leaf.view, node, removeMarker(text, t.id))) return;
        }
      }
      await this.app.vault.process(file, (json) => {
        const nodeId = canvasNodeWithMarker(json, t.id);
        return (nodeId && editCanvasNodeText(json, nodeId, (s) => removeMarker(s, t.id))) || json;
      });
    }
  }

  // ------------------------------------------------------------ navigation

  async openPanel(opts: { thread?: string; all?: boolean }) {
    const leaf = await singleLeaf(this.app, COMMENTS_VIEW_TYPE);
    if (!leaf) return;
    await this.app.workspace.revealLeaf(leaf);
    const view = leaf.view;
    if (!(view instanceof CommentsView)) return;
    if (opts.thread) {
      await view.focusThread(opts.thread);
      callPlugins(this.app, COMMENT_THREAD_OPENED, opts.thread);
    } else if (opts.all) view.showAll();
    else await view.showPage(this.app.workspace.getActiveFile()?.path ?? null);
  }

  private leafShowing(file: TFile): WorkspaceLeaf | null {
    let found: WorkspaceLeaf | null = null;
    this.app.workspace.iterateRootLeaves((leaf) => {
      if (!found && leaf.view instanceof FileView && leaf.view.file === file) found = leaf;
    });
    return found;
  }

  /** Shows a file: the tab already showing it, or a new tab. */
  async openFileInTab(file: TFile) {
    let leaf = this.leafShowing(file);
    if (!leaf) {
      leaf = this.app.workspace.getLeaf("tab");
      await leaf.openFile(file);
    }
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  /** Opens the thread's file and shows the commented spot. `newTab`: not in the current tab. */
  async jumpTo(t: Thread, newTab = false) {
    const file = this.app.vault.getFileByPath(t.path);
    if (!file) {
      new Notice("This file isn't in the vault any more (or isn't synced yet).");
      return;
    }
    let leaf = this.leafShowing(file);
    if (!leaf) {
      leaf = this.app.workspace.getLeaf(newTab ? "tab" : false);
      await leaf.openFile(file);
    }
    this.app.workspace.setActiveLeaf(leaf, { focus: true });
    await this.app.workspace.revealLeaf(leaf);
    const view = leaf.view;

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
      if (typeof reveal === "function") window.setTimeout(() => reveal.call(view, t.row, t.col), 50);
      return;
    }
    if (canvasOf(view) && t.anchor === "point" && t.x !== undefined && t.y !== undefined) {
      const { x, y } = t;
      window.setTimeout(() => focusPoint(view, x, y, t.id), 50);
      return;
    }
    if (canvasOf(view)) {
      const nodeId = t.node ?? canvasNodeWithMarker(await this.app.vault.cachedRead(file), t.id);
      if (nodeId) window.setTimeout(() => focusNode(view, nodeId), 50);
    }
  }

  // ------------------------------------------------------------ housekeeping

  private async onRename(path: string, oldPath: string) {
    for (const t of this.store.all()) {
      const next = renamedPath(t.path, oldPath, path);
      if (next) await this.store.save({ ...t, path: next });
    }
  }

  /**
   * Threads whose file is gone (renamed by a teammate: git shows that as delete + create, so no
   * rename event) are found again by looking for their marker in notes and canvases.
   */
  private async repairOrphans() {
    const { vault } = this.app;
    const lost = this.store.open().filter((t) => t.anchor === "marker" && !vault.getFileByPath(t.path));
    if (!lost.length) return;
    const files = vault.getFiles().filter((f) => f.extension === "md" || f.extension === "canvas");
    for (const file of files) {
      if (!lost.length) break;
      const text = await vault.cachedRead(file).catch(() => "");
      if (!text.includes("[💬")) continue;
      for (const t of [...lost]) {
        if (!text.includes(markerText(t.id))) continue;
        await this.store.save({ ...t, path: file.path });
        lost.splice(lost.indexOf(t), 1);
      }
    }
  }

  // ------------------------------------------------------------ UI refresh

  private refreshUi() {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) refreshEditorView((leaf.view.editor as unknown as EditorWithCm).cm);
    });
    refreshRenderedBadges(this);
    this.renderHeaderActions();
    this.drawings.refresh();
    this.decorateCanvases();
    callPlugins(this.app, COMMENTS_CHANGED);
    const open = this.store.open().length;
    const mine = this.myOpenMentions().length;
    this.ribbonBadge.setText(mine ? String(mine) : "");
    const parts = [open ? `${open} open` : "", mine ? `${mine} for you` : ""].filter(Boolean);
    this.ribbon.setAttr("aria-label", parts.length ? `Comments (${parts.join(", ")})` : "Comments");
  }

  /** "Ada: the first words of the comment…", shown when hovering a pin. */
  private pinLabel(t: Thread): string {
    const m = t.messages[0];
    if (!m) return "Comment";
    const text = this.plainText(m).replace(/\s+/g, " ").trim();
    const short = text.length > 80 ? `${text.slice(0, 79)}…` : text;
    return `${this.authorName(m)}: ${short}`;
  }

  private decorateCanvases() {
    for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
      const view = leaf.view;
      const path = (view as FileView).file?.path;
      if (!path) continue;
      const open = this.store.forFile(path).filter((t) => !t.resolved);
      const threads = open.filter((t) => t.anchor === "node" && t.node);
      renderPins(
        view,
        open
          .filter((t) => t.anchor === "point" && t.x !== undefined && t.y !== undefined)
          .map((t) => ({ id: t.id, x: t.x!, y: t.y!, label: this.pinLabel(t), count: t.messages.length })),
        {
          open: (id) => this.openThread(id),
          menu: (id, e) => {
            const menu = new Menu();
            menu.addItem((i) =>
              i
                .setTitle("Open comment")
                .setIcon("message-square")
                .onClick(() => this.openThread(id))
            );
            menu.addItem((i) =>
              i
                .setTitle("Resolve")
                .setIcon("check")
                .onClick(() => void this.resolve(id))
            );
            menu.showAtMouseEvent(e);
          }
        }
      );
      decorateCanvas(
        view,
        (nodeId) => threads.filter((t) => t.node === nodeId).length,
        (nodeId) => {
          const t = threads.find((x) => x.node === nodeId);
          if (t) this.openThread(t.id);
        }
      );
    }
  }

  /**
   * A comment button in the header of every open file: "💬 N" opens the panel on that page when
   * it has open comments. Otherwise it adds a comment: on the selected text (or canvas card), else
   * on the whole page.
   */
  private renderHeaderActions() {
    const alive = new Set<FileView>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof FileView) || view.getViewType() === COMMENTS_VIEW_TYPE) return;
      alive.add(view);
      const count = view.file ? this.store.forFile(view.file.path).filter((t) => !t.resolved).length : 0;
      let el = this.headerActions.get(view);
      if (!el) {
        el = view.addAction("message-square-plus", "Add comment", () => void this.onHeaderAction(view));
        el.addClass("odd-comments-header-action");
        this.headerActions.set(view, el);
      }
      el.toggle(Boolean(view.file));
      el.empty();
      setIcon(el, count ? "message-square" : "message-square-plus");
      if (count) el.createSpan({ cls: "odd-comments-header-count", text: String(count) });
      el.setAttr(
        "aria-label",
        count ? `${count === 1 ? "1 open comment" : `${count} open comments`}: show them` : "Add comment"
      );
    });
    for (const view of [...this.headerActions.keys()]) if (!alive.has(view)) this.headerActions.delete(view);
  }

  private async onHeaderAction(view: FileView) {
    const file = view.file;
    if (!file) return;
    if (this.store.forFile(file.path).some((t) => !t.resolved)) {
      await this.openPanel({});
      return;
    }
    if (view instanceof MarkdownView && view.getMode() === "source" && view.editor.somethingSelected()) {
      await this.commentOnSelection(view.editor, file);
      return;
    }
    const node = canvasOf(view) ? selectedNode(view) : null;
    if (node) {
      await this.commentOnCard(view, file, node);
      return;
    }
    await this.commentOnFile(file);
  }
}

/** Sets `mentions` from the text (the file keeps both, for other plugins). */
function withMentions(m: CommentMessage): CommentMessage {
  const ids = mentionIds(m.text);
  return ids.length ? { ...m, mentions: ids } : m;
}

/** Just the author fields, in file order (no stray `authorId: undefined`). */
function authorFields(a: Author): Author {
  return a.authorId ? { author: a.author, authorId: a.authorId } : { author: a.author };
}

class CommentsSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: CommentsPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl: el } = this;
    el.empty();
    settingsIntro(
      el,
      "Odd Comments",
      "Comment on pages, parts of a page, canvases, table cells and any file, or draw on pictures. " +
        "Reply, mention teammates, and resolve when it's dealt with."
    );

    const identity = identityApi(this.app);
    if (identity) {
      const me = identity.me();
      new Setting(el)
        .setName("Your profile")
        .setDesc(
          me
            ? `Your comments are signed ${me.name}, from your Odd Identity profile.`
            : "Set up your Odd Identity profile so teammates see who wrote each comment."
        )
        .addButton((b) =>
          b.setButtonText(me ? "Edit profile" : "Set up").onClick(() => {
            if (me) identity.openSettings();
            else void identity.setUp().then(() => this.display());
          })
        );
    } else {
      new Setting(el)
        .setName("Your name")
        .setDesc("Shown on your comments. Only on this computer.")
        .addText((t) =>
          t
            .setPlaceholder("Alex")
            .setValue(this.plugin.localName)
            .onChange((v) => {
              this.plugin.localName = v;
            })
        );
    }

    settingsHowItWorks(el, [
      [
        "Comment on part of a page",
        "Select some text, right-click → Add comment. A small 💬 mark is added to the page; click it to open " +
          "the conversation. In source mode the mark shows as [💬abc123]: leave it there."
      ],
      [
        "Comment on a file, a canvas or a table cell",
        "Right-click a file in the file list or a card on a canvas → Add comment. Right-click empty space on a " +
          "canvas → Add comment here, or a table cell → Comment on this cell."
      ],
      [
        "Draw on a picture",
        "On a picture, click Draw instead in the comment window (or Draw on this file in the Comments panel). " +
          "Draw, add a message if you like, then Post. Drawings show on the picture until their comment is " +
          "resolved; the eye button at the top right of the tab hides them for a moment."
      ],
      [
        "The comment button",
        "At the top right of every page. When the page has open comments it shows how many and opens them " +
          "in the Comments panel. Otherwise it adds a comment: on the selected text or canvas card, else on " +
          "the whole page."
      ],
      [
        "Reply and resolve",
        "The Comments panel (💬 in the left bar) shows all open comments, or just the open page's; click one " +
          "to jump to it. Resolve a comment when it's dealt with: its mark disappears from the page, and it's " +
          "deleted for good after a month."
      ],
      [
        "Mention a teammate",
        "Type @ in a comment and pick a name. They see it at the top of Odd Activity, and as a number on " +
          "the 💬 button, until they mark it as seen (or the comment is resolved)."
      ],
      [
        "Where comments are kept",
        "One small file per conversation in the hidden .comments folder of the vault, synced like everything else."
      ]
    ]);
  }
}
