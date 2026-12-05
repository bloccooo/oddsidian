import { COMMENT_THREAD_OPENED } from "@oddsidian/shared/comments";
import { personDisplay, renderAvatar } from "@oddsidian/shared/identity";
import { callPlugins } from "@oddsidian/shared/obsidian";
import { ItemView, TFile, type WorkspaceLeaf, setIcon } from "obsidian";
import { enterSends } from "./compose";
import { drawingSvg, renderShapes } from "./drawing/render";
import { aspectChanged, isDrawable } from "./drawing/shapes";
import { attachMentionPicker, renderMessageText } from "./mentions";
import type CommentsPlugin from "./main";
import { markerText, mentionIds, middleEllipsis, sortForFile, timeAgo, type Thread } from "./thread";

export const COMMENTS_VIEW_TYPE = "odd-comments";

type Mode = "page" | "all";

/** Threads longer than this show their first message, "N earlier replies", then the last few. */
const COLLAPSE_OVER = 5;
const SHOWN_LAST = 3;

/** Right-sidebar panel: every open comment (the default), or the open page's threads. */
export class CommentsView extends ItemView {
  private mode: Mode = "all";
  /** The file whose comments are shown; follows the active file. */
  private filePath: string | null = null;
  /** Its text, to order threads by position and spot removed markers. */
  private fileText: string | null = null;
  private focusedId: string | null = null;
  private drafts = new Map<string, string>();
  private showResolved = false;
  /** Threads with a save running (reply, resolve…): their buttons wait. */
  private busy = new Set<string>();
  /** Long threads opened in full. */
  private expanded = new Set<string>();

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
    this.expanded.add(id);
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

  /** The open page's comments (the comment button at the top right of a page). */
  async showPage(path: string | null) {
    this.mode = "page";
    await this.setFile(path);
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

    if (this.mode === "page") this.renderPage(root);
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
      const intro = root.createDiv({ cls: "odd-comments-intro", text: "Open a file to see its comments. " });
      this.switchLink(intro, "Show all instead.", "all");
      return;
    }
    const head = root.createDiv({ cls: "odd-comments-head" });
    this.fileTitle(head.createDiv({ cls: "odd-comments-file" }), path);
    const intro = head.createDiv({ cls: "odd-comments-intro", text: "Showing comments for this file." });
    intro.createEl("br");
    this.switchLink(intro, "Show all instead.", "all");
    if (file) {
      // Side by side: "New comment" and, on pictures, "Draw on this file".
      const buttons = head.createDiv({ cls: "odd-comments-add-row" });
      const add = buttons.createEl("button", { cls: "odd-comments-add" });
      setIcon(add.createSpan(), "message-square-plus");
      add.createSpan({ text: "New comment" });
      add.onclick = () => void this.plugin.commentOnFile(file);
      if (isDrawable(file.extension)) {
        const draw = buttons.createEl("button", { cls: "odd-comments-add" });
        setIcon(draw.createSpan(), "pencil");
        draw.createSpan({ text: "Draw on this file" });
        draw.onclick = () => void this.plugin.drawOnFile(file);
      }
    } else {
      head.createDiv({ cls: "odd-comments-hint", text: LOST_FILE });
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

  /** An underlined sentence that switches between all comments and this page's. */
  private switchLink(parent: HTMLElement, text: string, mode: Mode): HTMLElement {
    const a = parent.createEl("a", { cls: "odd-comments-switch", text, href: "#" });
    a.onclick = (e) => {
      e.preventDefault();
      this.mode = mode;
      this.render();
    };
    return a;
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
    if (t.anchor === "point") return "A spot on the canvas";
    if (t.anchor === "cell") return "A table cell";
    if (t.anchor === "marker") return "Part of the note";
    return t.path.endsWith(".md") ? "The whole note" : "The whole file";
  }

  /** I'm @mentioned in it and haven't marked it as seen yet. */
  private waitingForMe(t: Thread): boolean {
    const me = this.plugin.myId();
    return me !== null && t.messages.some((m) => mentionIds(m.text).includes(me) && !m.checkedBy?.includes(me));
  }

  /** A thread: target, messages, reply box. Clicking it shows the commented spot. */
  private card(root: HTMLElement, t: Thread, fileText: string | null) {
    const card = root.createDiv({ cls: "odd-comment-card", attr: { "data-id": t.id } });
    card.toggleClass("is-focused", t.id === this.focusedId);
    card.toggleClass("is-resolved", Boolean(t.resolved));
    card.toggleClass("is-mentioning-me", this.mode === "all" && !t.resolved && this.waitingForMe(t));
    card.addEventListener("click", (e) => {
      // Typing a reply or selecting text to copy isn't "go there".
      if ((e.target as HTMLElement).closest("textarea, button, a, .clickable-icon, .odd-comment-reply-hint")) return;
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

    // What it's on, with resolve/reopen at the right. On a canvas, which card it's on doesn't help
    // (clicking the comment shows it): no target line, the button joins the first name row.
    const showTarget = !t.path.endsWith(".canvas");
    const actions = createDiv({ cls: "odd-comment-card-actions" });
    if (showTarget) {
      const head = card.createDiv({ cls: "odd-comment-card-head" });
      const target = head.createDiv({ cls: "odd-comment-target" });
      target.toggleClass("is-quote", Boolean(t.quote) && !t.drawing);
      target.setText(this.targetLabel(t));
      head.appendChild(actions);
    }
    const action = (icon: string, label: string, run: () => Promise<unknown>) => {
      const el = actions.createDiv({ cls: "clickable-icon", attr: { "aria-label": label } });
      el.toggleClass("is-disabled", this.busy.has(t.id));
      setIcon(el, icon);
      el.onclick = (e) => {
        e.stopPropagation();
        el.addClass("is-disabled");
        this.whileBusy(t.id, run);
      };
    };
    if (t.resolved) action("rotate-ccw", "Reopen", () => this.plugin.reopen(t.id));
    else action("check", "Resolve", () => this.plugin.resolve(t.id));

    // Shown in "all" (the "This file only" view says it once at the top).
    if (this.mode === "all" && !this.app.vault.getFileByPath(t.path)) {
      card.createDiv({ cls: "odd-comments-hint", text: LOST_FILE });
    } else if (!t.resolved && t.anchor === "marker" && fileText !== null && !fileText.includes(markerText(t.id))) {
      card.createDiv({
        cls: "odd-comments-hint",
        text: "The marked text was removed from the note (or isn't synced yet)."
      });
    }

    if (t.drawing) this.drawingPreview(card, t);

    const now = new Date();
    const waiting = !t.resolved && this.waitingForMe(t);
    // Long threads: the first message, "N earlier replies", the last few. Not while a mention of
    // me is waiting (it could be in the hidden part).
    const collapsed = t.messages.length > COLLAPSE_OVER && !waiting && !this.expanded.has(t.id);
    const hiddenUntil = collapsed ? t.messages.length - SHOWN_LAST : 0;
    t.messages.forEach((m, i) => {
      if (i > 0 && i < hiddenUntil) {
        if (i === 1) this.earlierLink(card, t.id, hiddenUntil - 1);
        return;
      }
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
      if (i === 0 && !showTarget) meta.appendChild(actions);
      // A drawing can be posted without a message.
      if (m.text) renderMessageText(this.app, msg.createDiv({ cls: "odd-comment-text" }), m.text, m.checkedBy);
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

    // Mentioned here and not seen yet: the placeholder reads "Reply or mark as seen…", the
    // underlined part ticks ✓ on those messages. A real placeholder can't hold a link, so it's
    // drawn over the empty box.
    const box = card.createDiv({ cls: "odd-comment-reply-box" });
    const area = box.createEl("textarea", {
      cls: "odd-comment-reply",
      attr: { placeholder: waiting ? "" : "Reply… (@ to mention someone)", rows: "1", "data-id": t.id }
    });
    attachMentionPicker(this.app, area);
    area.value = this.drafts.get(t.id) ?? "";
    // While a reply is being saved, the box waits (no second send).
    area.readOnly = this.busy.has(t.id);
    area.toggleClass("is-sending", this.busy.has(t.id));
    let hint: HTMLElement | null = null;
    if (waiting) {
      hint = box.createDiv({ cls: "odd-comment-reply-hint" });
      // One line of text (not flex items), so the spaces around the link are kept.
      const line = hint.createSpan({ text: "Reply or " });
      const seen = line.createEl("a", { text: "mark as seen", href: "#" });
      seen.setAttr("aria-label", "You were mentioned here: mark it as seen once you've dealt with it");
      line.appendText("…");
      seen.onclick = (e) => {
        e.preventDefault();
        this.whileBusy(t.id, () => this.plugin.markMentionsSeen(t.id));
      };
      hint.addEventListener("click", (e) => {
        if (e.target !== seen) area.focus();
      });
      hint.toggle(!area.value);
    }
    const grow = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight}px`;
    };
    area.addEventListener("input", () => {
      this.drafts.set(t.id, area.value);
      hint?.toggle(!area.value);
      grow();
    });
    window.requestAnimationFrame(grow);
    enterSends(area, () => {
      const text = area.value.trim();
      if (!text || this.busy.has(t.id)) return;
      area.readOnly = true;
      area.addClass("is-sending");
      // Sent: the box empties. Not sent (cancelled, or failed: a Notice says so): the text stays.
      this.whileBusy(t.id, async () => {
        if (await this.plugin.reply(t.id, text)) this.drafts.delete(t.id);
      });
    });
  }

  /** Runs a save for a thread, ignoring its buttons until it's done, then redraws. */
  private whileBusy(id: string, run: () => Promise<unknown>) {
    if (this.busy.has(id)) return;
    this.busy.add(id);
    void run().finally(() => {
      this.busy.delete(id);
      this.render();
    });
  }

  /** "4 earlier replies": opens the whole thread. */
  private earlierLink(card: HTMLElement, id: string, count: number) {
    const a = card.createEl("a", {
      cls: "odd-comment-earlier",
      text: count === 1 ? "1 earlier reply" : `${count} earlier replies`,
      href: "#"
    });
    a.onclick = (e) => {
      e.preventDefault();
      this.expanded.add(id);
      this.render();
    };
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

  // ------------------------------------------------------------ all open

  private renderAll(root: HTMLElement) {
    const intro = root.createDiv({ cls: "odd-comments-intro", text: "Showing all open comments." });
    const current = this.filePath ? this.app.vault.getFileByPath(this.filePath) : null;
    if (current) {
      intro.createEl("br");
      const name = current.extension === "md" ? current.basename : current.name;
      const link = this.switchLink(intro, `Show ${middleEllipsis(name)} only.`, "page");
      if (name !== middleEllipsis(name)) link.setAttr("aria-label", name);
    }
    const open = this.plugin.store.open();
    if (!open.length) {
      root.createDiv({ cls: "odd-comments-empty", text: "No open comments. All done!" });
      return;
    }
    // Comments waiting for me first (accented), then the rest by file.
    const mine = open.filter((t) => this.waitingForMe(t)).sort((a, b) => lastAt(b).localeCompare(lastAt(a)));
    if (mine.length) {
      const group = root.createDiv({ cls: "odd-comments-group odd-comments-group-mine" });
      for (const t of mine) {
        this.groupTitle(group, t.path);
        this.card(group, t, t.path === this.filePath ? this.fileText : null);
      }
    }
    const byFile = new Map<string, Thread[]>();
    for (const t of open) {
      if (mine.includes(t)) continue;
      byFile.set(t.path, [...(byFile.get(t.path) ?? []), t]);
    }
    for (const path of [...byFile.keys()].sort((a, b) => a.localeCompare(b))) {
      const threads = byFile.get(path)!.sort((a, b) => a.created.localeCompare(b.created));
      const group = root.createDiv({ cls: "odd-comments-group" });
      this.groupTitle(group, path);
      // Same cards as "This page". Only the shown page's text is at hand for the "mark removed" hint.
      for (const t of threads) this.card(group, t, path === this.filePath ? this.fileText : null);
    }
  }

  /** A file's heading in "all open": its name (a link), then its folder, faint. */
  private groupTitle(group: HTMLElement, path: string) {
    const title = group.createDiv({ cls: "odd-comments-group-title" });
    this.fileTitle(title, path);
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (folder) title.createSpan({ cls: "odd-comments-group-folder", text: folder });
    if (!this.app.vault.getFileByPath(path)) {
      title.createSpan({ cls: "odd-comments-group-folder", text: "(file missing)" });
    }
  }
}

/** On a card or panel whose file is gone (and wasn't found again through git or its 💬 mark). */
const LOST_FILE = "This file was renamed or deleted. Resolve the comment if it's no longer needed.";

/** When the thread last had a message. */
function lastAt(t: Thread): string {
  return t.messages[t.messages.length - 1]?.at ?? t.created;
}
