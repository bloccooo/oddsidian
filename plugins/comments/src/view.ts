import { COMMENT_THREAD_OPENED } from "@oddsidian/shared/comments";
import { personDisplay, renderAvatar } from "@oddsidian/shared/identity";
import { callPlugins } from "@oddsidian/shared/obsidian";
import { ItemView, TFile, type WorkspaceLeaf, setIcon } from "obsidian";
import { enterSends } from "./compose";
import { drawingSvg, renderShapes } from "./drawing/render";
import { aspectChanged, isDrawable } from "./drawing/shapes";
import { attachMentionPicker, renderMessageText } from "./mentions";
import type CommentsPlugin from "./main";
import { markerText, mentionIds, openMentions, sortForFile, timeAgo, type Thread } from "./thread";

export const COMMENTS_VIEW_TYPE = "odd-comments";

type Mode = "page" | "mine" | "all";

/** Right-sidebar panel: the open page's threads (reply, resolve), or every open comment. */
export class CommentsView extends ItemView {
  private mode: Mode = "page";
  /** The file whose comments are shown; follows the active file. */
  private filePath: string | null = null;
  /** Its text, to order threads by position and spot removed markers. */
  private fileText: string | null = null;
  private focusedId: string | null = null;
  private drafts = new Map<string, string>();
  private showResolved = false;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: CommentsPlugin
  ) {
    super(leaf);
  }

  override getViewType() {
    return COMMENTS_VIEW_TYPE;
  }

  override getDisplayText() {
    return "Comments";
  }

  override getIcon() {
    return "message-square";
  }

  override async onOpen() {
    this.contentEl.addClass("odd-comments");
    this.registerEvent(
      this.app.workspace.on("file-open", (f) => {
        if (f && f.path !== this.filePath) void this.setFile(f.path);
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f instanceof TFile && f.path === this.filePath) void this.loadText();
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (f, old) => {
        if (old === this.filePath) void this.setFile(f.path);
      })
    );
    this.register(this.plugin.store.onChange(() => this.render()));
    await this.setFile(this.app.workspace.getActiveFile()?.path ?? null);
  }

  async setFile(path: string | null) {
    if (path !== this.filePath) {
      this.filePath = path;
      this.showResolved = false;
    }
    await this.loadText();
  }

  private async loadText() {
    const file = this.filePath ? this.app.vault.getFileByPath(this.filePath) : null;
    const textual = file && (file.extension === "md" || file.extension === "canvas");
    this.fileText = textual ? await this.app.vault.cachedRead(file).catch(() => null) : null;
    this.render();
  }

  /** Shows one thread: switches to its file, scrolls to it and puts the cursor in the reply box. */
  async focusThread(id: string) {
    const t = this.plugin.store.get(id);
    if (!t) return;
    this.mode = "page";
    this.focusedId = id;
    if (t.resolved) this.showResolved = true;
    await this.setFile(t.path);
    const card = this.contentEl.querySelector<HTMLElement>(`.odd-comment-card[data-id="${id}"]`);
    card?.scrollIntoView({ block: "nearest" });
    card?.querySelector<HTMLTextAreaElement>("textarea")?.focus();
  }

  showAll() {
    this.mode = "all";
    this.render();
  }

  showMine() {
    this.mode = "mine";
    this.render();
  }

  render() {
    const root = this.contentEl;
    // Keep what's being typed (and where) across re-renders.
    const active = document.activeElement;
    const typing =
      active instanceof HTMLTextAreaElement && root.contains(active)
        ? { id: active.dataset.id, start: active.selectionStart, end: active.selectionEnd }
        : null;
    const scroll = root.scrollTop;
    // The "@" list belongs to a textarea that's about to be redrawn.
    for (const el of Array.from(document.body.querySelectorAll(".odd-mention-picker"))) el.remove();
    root.empty();

    const tabs = root.createDiv({ cls: "odd-comments-tabs" });
    const openCount = this.plugin.store.open().length;
    const tab = (mode: Mode, label: string) => {
      const b = tabs.createEl("button", { text: label, cls: "odd-comments-tab" });
      b.toggleClass("is-active", this.mode === mode);
      b.onclick = () => {
        this.mode = mode;
        this.render();
      };
    };
    tab("page", "This page");
    const me = this.plugin.myId();
    if (me) {
      const mine = this.plugin.myOpenMentions().length;
      tab("mine", mine ? `For you (${mine})` : "For you");
    } else if (this.mode === "mine") {
      this.mode = "all";
    }
    tab("all", openCount ? `All open (${openCount})` : "All open");

    if (this.mode === "page") this.renderPage(root);
    else if (this.mode === "mine") this.renderMine(root);
    else this.renderAll(root);

    root.scrollTop = scroll;
    if (typing?.id) {
      const area = root.querySelector<HTMLTextAreaElement>(`textarea[data-id="${typing.id}"]`);
      if (area) {
        area.focus();
        area.setSelectionRange(typing.start, typing.end);
      }
    }
  }

  // ------------------------------------------------------------ this page

  private renderPage(root: HTMLElement) {
    const path = this.filePath;
    const file = path ? this.app.vault.getFileByPath(path) : null;
    if (!path) {
      root.createDiv({ cls: "odd-comments-empty", text: "Open a page to see its comments." });
      return;
    }
    const head = root.createDiv({ cls: "odd-comments-head" });
    this.fileTitle(head.createDiv({ cls: "odd-comments-file" }), path);
    if (file) {
      const add = head.createEl("button", { cls: "odd-comments-add" });
      setIcon(add.createSpan(), "message-square-plus");
      add.createSpan({ text: file.extension === "md" ? "Comment on this page" : "Comment on this file" });
      add.onclick = () => void this.plugin.commentOnFile(file);
      if (isDrawable(file.extension)) {
        const draw = head.createEl("button", { cls: "odd-comments-add" });
        setIcon(draw.createSpan(), "pencil");
        draw.createSpan({ text: "Draw on this file" });
        draw.onclick = () => void this.plugin.drawOnFile(file);
      }
    } else {
      head.createDiv({ cls: "odd-comments-hint", text: "This file isn't in the vault any more." });
    }

    const threads = this.plugin.store.forFile(path);
    const open = sortForFile(
      threads.filter((t) => !t.resolved),
      this.fileText
    );
    const resolved = threads
      .filter((t) => t.resolved)
      .sort((a, b) => (b.resolved?.at ?? "").localeCompare(a.resolved?.at ?? ""));

    if (!open.length) {
      root.createDiv({ cls: "odd-comments-empty", text: "No comments here." });
    }
    for (const t of open) this.card(root, t, this.fileText);

    if (resolved.length) {
      const toggle = root.createDiv({ cls: "odd-comments-resolved-toggle" });
      setIcon(toggle.createSpan(), this.showResolved ? "chevron-down" : "chevron-right");
      toggle.createSpan({ text: `Resolved (${resolved.length})` });
      toggle.onclick = () => {
        this.showResolved = !this.showResolved;
        this.render();
      };
      if (this.showResolved) {
        root.createDiv({ cls: "odd-comments-hint", text: "Resolved comments are deleted after a month." });
        for (const t of resolved) this.card(root, t, this.fileText);
      }
    }
  }

  /** The file's name with its extension; clicking it opens the file in a tab. */
  private fileTitle(parent: HTMLElement, path: string) {
    const name = path.split("/").pop() ?? path;
    const file = this.app.vault.getFileByPath(path);
    if (!file) {
      parent.createSpan({ text: name });
      return;
    }
    const a = parent.createEl("a", { cls: "odd-comments-file-link", text: name, href: "#" });
    a.setAttr("aria-label", `Open ${path}`);
    a.onclick = (e) => {
      e.preventDefault();
      void this.plugin.openFileInTab(file);
    };
  }

  private targetLabel(t: Thread): string {
    if (t.drawing) return "A drawing on the picture";
    if (t.quote) return t.quote;
    if (t.anchor === "node") return "A card on the canvas";
    if (t.anchor === "cell") return "A table cell";
    if (t.anchor === "marker") return "Part of the page";
    return t.path.endsWith(".md") ? "The whole page" : "The whole file";
  }

  /** A thread: target, messages, reply box. Clicking it shows the commented spot. */
  private card(root: HTMLElement, t: Thread, fileText: string | null) {
    const card = root.createDiv({ cls: "odd-comment-card", attr: { "data-id": t.id } });
    card.toggleClass("is-focused", t.id === this.focusedId);
    card.toggleClass("is-resolved", Boolean(t.resolved));
    card.addEventListener("click", (e) => {
      // Typing a reply or selecting text to copy isn't "go there".
      if ((e.target as HTMLElement).closest("textarea, button, .clickable-icon")) return;
      if (window.getSelection()?.toString()) return;
      this.focusedId = t.id;
      for (const c of Array.from(this.contentEl.querySelectorAll(".odd-comment-card.is-focused"))) {
        c.removeClass("is-focused");
      }
      card.addClass("is-focused");
      callPlugins(this.app, COMMENT_THREAD_OPENED, t.id);
      // On "This page", a whole-page comment is already "shown"; elsewhere, open its file.
      if (t.anchor !== "file" || this.mode !== "page") void this.plugin.jumpTo(t);
    });

    const head = card.createDiv({ cls: "odd-comment-card-head" });
    const target = head.createDiv({ cls: "odd-comment-target" });
    target.toggleClass("is-quote", Boolean(t.quote) && !t.drawing);
    target.setText(this.targetLabel(t));
    const actions = head.createDiv({ cls: "odd-comment-card-actions" });
    const action = (icon: string, label: string, run: () => void) => {
      const el = actions.createDiv({ cls: "clickable-icon", attr: { "aria-label": label } });
      setIcon(el, icon);
      el.onclick = (e) => {
        e.stopPropagation();
        run();
      };
    };
    if (t.resolved) action("rotate-ccw", "Reopen", () => void this.plugin.reopen(t.id));
    else action("check", "Resolve", () => void this.plugin.resolve(t.id));

    if (!t.resolved && t.anchor === "marker" && fileText !== null && !fileText.includes(markerText(t.id))) {
      card.createDiv({
        cls: "odd-comments-hint",
        text: "The marked text was removed from the page (or isn't synced yet)."
      });
    }

    if (t.drawing) this.drawingPreview(card, t);

    const now = new Date();
    t.messages.forEach((m, index) => {
      const msg = card.createDiv({ cls: "odd-comment-message" });
      const meta = msg.createDiv({ cls: "odd-comment-meta" });
      const who = personDisplay(this.app, { id: m.authorId, name: m.author });
      renderAvatar(meta, who, 18).addClass("odd-comment-avatar");
      meta.createSpan({ cls: "odd-comment-author", text: who.name });
      meta.createSpan({
        cls: "odd-comment-time",
        text: timeAgo(m.at, now),
        attr: { "aria-label": m.at ? new Date(m.at).toLocaleString() : "" }
      });
      // A drawing can be posted without a message.
      if (m.text) renderMessageText(this.app, msg.createDiv({ cls: "odd-comment-text" }), m.text, m.checkedBy);
      const me = this.plugin.myId();
      if (me && !t.resolved && mentionIds(m.text).includes(me)) {
        const done = m.checkedBy?.includes(me) ?? false;
        const btn = msg.createEl("button", { cls: "odd-mention-check" });
        btn.toggleClass("is-checked", done);
        setIcon(btn.createSpan(), done ? "check-check" : "check");
        btn.createSpan({ text: done ? "Checked (undo)" : "Mark as checked" });
        btn.setAttr(
          "aria-label",
          done ? "You checked this mention. Click to undo." : "You were mentioned here. Tick when you've dealt with it."
        );
        btn.onclick = (e) => {
          e.stopPropagation();
          void this.plugin.checkMention(t.id, index, !done);
        };
      }
    });
    if (t.resolved) {
      const resolver =
        t.resolved.by || t.resolved.byId
          ? personDisplay(this.app, { id: t.resolved.byId, name: t.resolved.by }).name
          : "";
      card.createDiv({
        cls: "odd-comments-hint",
        text: `Resolved${resolver ? ` by ${resolver}` : ""} ${timeAgo(t.resolved.at, now)}.`
      });
      return;
    }

    const area = card.createEl("textarea", {
      cls: "odd-comment-reply",
      attr: { placeholder: "Reply… (@ to mention someone)", rows: "1", "data-id": t.id }
    });
    attachMentionPicker(this.app, area);
    area.value = this.drafts.get(t.id) ?? "";
    const grow = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    };
    area.addEventListener("input", () => {
      this.drafts.set(t.id, area.value);
      grow();
    });
    window.requestAnimationFrame(grow);
    enterSends(area, () => {
      const text = area.value.trim();
      if (!text) return;
      void this.plugin.reply(t.id, text).then((ok) => {
        if (!ok) return;
        this.drafts.delete(t.id);
        area.value = "";
        this.render();
      });
    });
  }

  /** The picture, small, with the thread's drawing on it. */
  private drawingPreview(card: HTMLElement, t: Thread) {
    const drawing = t.drawing;
    const file = this.app.vault.getFileByPath(t.path);
    if (!drawing || !file) return;
    const box = card.createDiv({ cls: "odd-drawing-preview" });
    const img = box.createEl("img", { attr: { src: this.app.vault.getResourcePath(file), alt: file.name } });
    // The stored size only gives the coordinate space; the SVG is stretched over the picture.
    const w = drawing.w || 1000;
    const h = drawing.h || 1000;
    renderShapes(drawingSvg(box, "odd-drawing-threads", w, h), drawing.shapes, w, h);
    img.addEventListener("load", () => {
      if (!t.resolved && aspectChanged(drawing, img.naturalWidth, img.naturalHeight)) {
        box.insertAdjacentElement(
          "afterend",
          createDiv({
            cls: "odd-comments-hint",
            text: "The picture changed since this drawing was made: it may not line up any more."
          })
        );
      }
    });
  }

  // ------------------------------------------------------------ for you

  /** Threads where someone mentioned me and I haven't ticked ✓ yet, oldest mention first. */
  private renderMine(root: HTMLElement) {
    const me = this.plugin.myId();
    const waiting = me ? openMentions(this.plugin.store.open(), me) : [];
    root.createDiv({
      cls: "odd-comments-hint",
      text: "Comments where someone mentioned you. Tick ✓ Mark as checked on the message once you've dealt with it."
    });
    if (!waiting.length) {
      root.createDiv({ cls: "odd-comments-empty", text: "Nobody's waiting on you. All done!" });
      return;
    }
    const seen = new Set<string>();
    for (const { thread } of waiting) {
      if (seen.has(thread.id)) continue;
      seen.add(thread.id);
      const group = root.createDiv({ cls: "odd-comments-group" });
      const title = group.createDiv({ cls: "odd-comments-group-title" });
      this.fileTitle(title, thread.path);
      const folder = thread.path.includes("/") ? thread.path.slice(0, thread.path.lastIndexOf("/")) : "";
      if (folder) title.createSpan({ cls: "odd-comments-group-folder", text: folder });
      this.card(group, thread, thread.path === this.filePath ? this.fileText : null);
    }
  }

  // ------------------------------------------------------------ all open

  private renderAll(root: HTMLElement) {
    const open = this.plugin.store.open();
    if (!open.length) {
      root.createDiv({ cls: "odd-comments-empty", text: "No open comments. All done!" });
      return;
    }
    const byFile = new Map<string, Thread[]>();
    for (const t of open) byFile.set(t.path, [...(byFile.get(t.path) ?? []), t]);
    for (const path of [...byFile.keys()].sort((a, b) => a.localeCompare(b))) {
      const threads = byFile.get(path)!.sort((a, b) => a.created.localeCompare(b.created));
      const file = this.app.vault.getFileByPath(path);
      const group = root.createDiv({ cls: "odd-comments-group" });
      const title = group.createDiv({ cls: "odd-comments-group-title" });
      this.fileTitle(title, path);
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (folder) title.createSpan({ cls: "odd-comments-group-folder", text: folder });
      if (!file) title.createSpan({ cls: "odd-comments-group-folder", text: "(file missing)" });
      title.createSpan({ cls: "odd-comments-group-count", text: String(threads.length) });
      // Same cards as "This page". Only the shown page's text is at hand for the "mark removed" hint.
      for (const t of threads) this.card(group, t, path === this.filePath ? this.fileText : null);
    }
  }
}
