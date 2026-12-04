import { GIT_READ_METHOD, type GitReadResult, isCommentPath } from "@oddsidian/shared";
import {
  type Editor,
  type EventRef,
  FileView,
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  TFile,
  type View,
  debounce
} from "obsidian";
import {
  type CanvasNode,
  canvasLeaves,
  canvasOf,
  decorateCanvas,
  renderPins,
  nodeText,
  selectedNode,
  setNodeText
} from "./canvas";
import { COMMENTS_CHANGED, type CommentsApi } from "@oddsidian/shared/comments";
import { identityApi, personDisplay } from "@oddsidian/shared/identity";
import { callPlugins, isFileListMenu, pluginMethod } from "@oddsidian/shared/obsidian";
import { Authors, authorFields } from "./author";
import { hookCanvasBackgroundMenu } from "./canvas-menu";
import { NewThreads, withMentions } from "./create";
import { DrawingOverlays } from "./drawing/overlay";
import type { Drawing } from "./drawing/shapes";
import { commentMarkers, type MarkerHost, refreshEditorView } from "./editor";
import { HeaderActions } from "./header-actions";
import { type PanelOptions, jumpTo, openPanel, showFile } from "./navigate";
import { refreshRenderedBadges, renderMarkers } from "./reading";
import { findRenamed } from "./renames";
import { safely } from "./safely";
import { CommentsSettingTab } from "./settings";
import { type Adapter, ThreadStore } from "./store";
import {
  canvasNodeWithMarker,
  editCanvasNodeText,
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
import { COMMENTS_VIEW_TYPE, CommentsView } from "./view";

/** How often thread files are re-read (teammates' comments arriving with a sync). */
const RESCAN_MS = 10_000;
/** Redraws (badges, markers, pins) are grouped: many changes at once redraw once. */
const REFRESH_DEBOUNCE_MS = 100;
/** Looking for moved files' threads reads every note: done once things calm down after a pull. */
const REPAIR_DEBOUNCE_MS = 2000;
/**
 * After opening a thread's file, other plugins switch the sidebar (Odd Files shows its File info
 * tab for pictures, PDFs…): wait for that, then show the Comments panel on top.
 */
const SIDEBAR_SETTLE_MS = 150;
/** Longest comment excerpt on a canvas pin's tooltip. */
const PIN_LABEL_CHARS = 80;

interface EditorWithCm {
  cm?: unknown;
}

export default class CommentsPlugin extends Plugin implements MarkerHost {
  store!: ThreadStore;
  private authors!: Authors;
  private create!: NewThreads;
  private drawings!: DrawingOverlays;
  private headerActions!: HeaderActions;
  private ribbon!: HTMLElement;
  private ribbonBadge!: HTMLElement;
  private readonly refreshSoon = debounce(() => this.refreshUi(), REFRESH_DEBOUNCE_MS, true);
  private readonly repairSoon = debounce(() => void this.repairOrphans(), REPAIR_DEBOUNCE_MS, true);
  /** Lost threads already looked for (`id:path`): not looked for again until something changes. */
  private repairTried = new Set<string>();
  /** The commit the last rename lookup saw; a new one (after a sync) is worth another look. */
  private repairHead = "";

  override async onload() {
    this.store = new ThreadStore(this.app.vault.adapter as unknown as Adapter);
    this.authors = new Authors(this.app);
    this.create = new NewThreads({
      app: this.app,
      store: this.store,
      authors: this.authors,
      drawings: () => this.drawings,
      openPanel: (opts) => this.openPanel(opts)
    });
    this.drawings = new DrawingOverlays({
      app: this.app,
      drawingsFor: (path) =>
        this.store
          .forFile(path)
          .filter((t) => !t.resolved && t.drawing)
          .sort((a, b) => a.created.localeCompare(b.created))
          .map((t) => ({ id: t.id, drawing: t.drawing! })),
      postDrawing: (path, drawing, text) => this.create.postDrawing(path, drawing, text)
    });
    this.headerActions = new HeaderActions(
      this.app,
      (path) => this.store.forFile(path).filter((t) => !t.resolved).length,
      (view) => void this.onHeaderAction(view)
    );
    this.registerView(COMMENTS_VIEW_TYPE, (leaf) => new CommentsView(leaf, this));
    this.addSettingTab(new CommentsSettingTab(this.app, this, this.authors));

    this.registerEditorExtension(commentMarkers(this));
    this.registerMarkdownPostProcessor((el) => renderMarkers(el, this));

    // With mentions waiting for me, the ribbon shows how many.
    this.ribbon = this.addRibbonIcon("message-square", "Comments", () => void this.openPanel({ all: true }));
    this.ribbon.addClass("odd-comments-ribbon");
    this.ribbonBadge = this.ribbon.createSpan({ cls: "odd-comments-ribbon-badge" });
    this.addCommands();
    this.addMenus();

    this.register(
      this.store.onChange(() => {
        this.refreshSoon();
        // A teammate's thread can arrive pointing at a file renamed in the meantime.
        if (this.lostThreads().some((t) => !this.repairTried.has(`${t.id}:${t.path}`))) this.repairSoon();
      })
    );
    this.registerEvent(this.app.vault.on("rename", (f, old) => void this.onRename(f.path, old)));
    this.registerEvent(
      this.app.vault.on("create", () => {
        this.repairTried.clear();
        this.repairSoon();
      })
    );
    this.registerEvent(this.app.workspace.on("layout-change", () => this.refreshSoon()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.refreshSoon()));

    // Teammates' threads arrive with a git pull, outside Obsidian's index (dot-folder).
    // "raw" is a private vault event fired for every file change, dot-folders included.
    const onRaw = (path: unknown) => {
      if (typeof path === "string" && isCommentPath(path)) void this.store.scan();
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
    this.headerActions.destroy();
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
    await new Promise((r) => window.setTimeout(r, SIDEBAR_SETTLE_MS));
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
    await safely("Couldn't mark this as seen.", () => this.store.save(setChecked(t, index, me, checked)));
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
    const done = t;
    if (done !== start) await safely("Couldn't mark this as seen.", () => this.store.save(done));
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

  // ------------------------------------------------------------ identity

  /** Odd Git Sync, after each status refresh: new commits may explain where lost files went. */
  oddSyncStateChanged() {
    if (!this.lostThreads().length) return;
    void this.gitRead(["rev-parse", "--verify", "--quiet", "HEAD"]).then((r) => {
      const head = r?.code === 0 ? r.stdout.trim() : "";
      if (!head || head === this.repairHead) return;
      this.repairHead = head;
      this.repairTried.clear();
      this.repairSoon();
    });
  }

  /** Odd Identity calls this when a profile changes: redraw names and badges. */
  oddIdentityChanged() {
    this.refreshSoon();
  }

  /** Name typed in this plugin. Only used when Odd Identity isn't installed. */
  get localName(): string {
    return this.authors.localName;
  }

  set localName(name: string) {
    this.authors.localName = name;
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
    this.addCommand({ id: "show", name: "Show this note's comments", callback: () => void this.openPanel({}) });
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
      this.app.workspace.on("file-menu", (menu, file, source) => {
        if (!(file instanceof TFile) || isFileListMenu(source)) return;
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
    hookCanvasBackgroundMenu(this, (spot) => void this.create.commentOnSpot(spot.file, spot.x, spot.y));
  }

  // ------------------------------------------------------------ creating threads (public: the panel and Odd Tables use these)

  commentOnSelection(editor: Editor, file: TFile) {
    return this.create.commentOnSelection(editor, file);
  }

  commentOnFile(file: TFile) {
    return this.create.commentOnFile(file);
  }

  drawOnFile(file: TFile, text = "") {
    return this.create.drawOnFile(file, text);
  }

  commentOnCard(view: View, file: TFile, node: CanvasNode) {
    return this.create.commentOnCard(view, file, node);
  }

  /** Public, for Odd Tables: a comment on one cell of a `.table` file. */
  commentOnTableCell(file: TFile, row: string, col: string, quote: string) {
    return this.create.commentOnTableCell(file, row, col, quote);
  }

  /** Public, for Odd Tables: the open comments on cells of a table file. */
  tableCellThreads(path: string): { id: string; row: string; col: string }[] {
    return this.store
      .forFile(path)
      .filter((t) => !t.resolved && t.anchor === "cell" && t.row && t.col)
      .map((t) => ({ id: t.id, row: t.row!, col: t.col! }));
  }

  // ------------------------------------------------------------ replying, resolving

  /** Adds a reply. False when it wasn't saved (cancelled, or the save failed: then a Notice says so). */
  async reply(id: string, text: string): Promise<boolean> {
    const t = this.store.get(id);
    if (!t) return false;
    const author = await this.authors.ensure();
    if (!author) return false;
    const message = withMentions({
      ...authorFields(author),
      at: new Date().toISOString(),
      text: this.create.encode(text)
    });
    const next: Thread = { ...t, messages: [...t.messages, message] };
    return safely("Couldn't save your reply. It's still in the box.", () => this.store.save(next));
  }

  async resolve(id: string) {
    const t = this.store.get(id);
    if (!t || t.resolved) return;
    const by = this.authors.current();
    try {
      await this.removeMarkerFromFile(t);
    } catch (e) {
      console.error("[odd-comments]", e);
      const name = t.path.split("/").pop() ?? t.path;
      new Notice(`Resolving the comment, but its 💬 mark is still in ${name}: you can delete it by hand.`, 10_000);
    }
    // The mark is gone, so a reopened thread is about the whole file (or its canvas card).
    const anchor = t.anchor === "marker" ? (t.node ? "node" : "file") : t.anchor;
    await safely("Couldn't resolve this comment.", () =>
      this.store.save({
        ...t,
        anchor,
        resolved: {
          by: by?.author ?? "",
          ...(by?.authorId ? { byId: by.authorId } : {}),
          at: new Date().toISOString()
        }
      })
    );
  }

  async reopen(id: string) {
    const t = this.store.get(id);
    if (!t?.resolved) return;
    const next = { ...t };
    delete next.resolved;
    await safely("Couldn't reopen this comment.", () => this.store.save(next));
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

  // ------------------------------------------------------------ navigation (public: the panel uses these)

  openPanel(opts: PanelOptions) {
    return openPanel(this.app, opts);
  }

  /** Shows a file: the tab already showing it, or a new tab. */
  async openFileInTab(file: TFile) {
    await showFile(this.app, file, true);
  }

  /** Opens the thread's file and shows the commented spot. `newTab`: not in the current tab. */
  jumpTo(t: Thread, newTab = false) {
    return jumpTo(this.app, t, newTab);
  }

  // ------------------------------------------------------------ housekeeping

  private async onRename(path: string, oldPath: string) {
    let failed = 0;
    for (const t of this.store.all()) {
      const next = renamedPath(t.path, oldPath, path);
      if (!next) continue;
      try {
        await this.store.save({ ...t, path: next });
      } catch (e) {
        console.error("[odd-comments]", e);
        failed++;
      }
    }
    if (failed) {
      const name = path.split("/").pop() ?? path;
      new Notice(`Some comments couldn't follow the rename of ${name}. They'll be looked for again later.`, 10_000);
      this.repairSoon();
    }
  }

  /** Open threads whose file isn't in the vault (renamed or deleted). */
  private lostThreads(): Thread[] {
    return this.store.open().filter((t) => !this.app.vault.getFileByPath(t.path));
  }

  /** Odd Git Sync's read-only git; null without it (or when it fails). */
  private async gitRead(args: string[]): Promise<GitReadResult | null> {
    const read = pluginMethod<(a: string[]) => Promise<GitReadResult>>(this.app, GIT_READ_METHOD);
    return read ? read(args).catch(() => null) : null;
  }

  /**
   * Threads whose file is gone without a rename event here (renamed outside Obsidian, or by a
   * teammate while this thread was written: git shows that as delete + create) are found again:
   * by their 💬 marker in notes and canvases, else through git's rename history.
   */
  private async repairOrphans() {
    const { vault } = this.app;
    const lost = this.lostThreads().filter((t) => !this.repairTried.has(`${t.id}:${t.path}`));
    if (!lost.length) return;
    for (const t of lost) this.repairTried.add(`${t.id}:${t.path}`);
    const move = (t: Thread, path: string) =>
      this.store.save({ ...t, path }).catch((e) => console.error("[odd-comments]", e));

    const markers = lost.filter((t) => t.anchor === "marker");
    if (markers.length) {
      const files = vault.getFiles().filter((f) => f.extension === "md" || f.extension === "canvas");
      for (const file of files) {
        if (!markers.length) break;
        const text = await vault.cachedRead(file).catch(() => "");
        if (!text.includes("[💬")) continue;
        for (const t of [...markers]) {
          if (!text.includes(markerText(t.id))) continue;
          await move(t, file.path);
          markers.splice(markers.indexOf(t), 1);
          lost.splice(lost.indexOf(t), 1);
        }
      }
    }

    if (!lost.length) return;
    const renamed = await findRenamed(
      (args) => this.gitRead(args).then((r) => r ?? { code: 1, stdout: "", stderr: "" }),
      lost,
      (path) => Boolean(vault.getFileByPath(path))
    );
    for (const t of lost) {
      const path = renamed.get(t.path);
      if (path) await move(t, path);
    }
  }

  // ------------------------------------------------------------ UI refresh

  private refreshUi() {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) refreshEditorView((leaf.view.editor as unknown as EditorWithCm).cm);
    });
    refreshRenderedBadges(this);
    this.headerActions.render();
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
    const short = text.length > PIN_LABEL_CHARS ? `${text.slice(0, PIN_LABEL_CHARS - 1)}…` : text;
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
   * The header button: with open comments on the file, the panel on them. Otherwise a new
   * comment: on the selected text (or canvas card), else on the whole file.
   */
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
