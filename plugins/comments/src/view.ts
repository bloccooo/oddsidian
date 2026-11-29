import { ItemView, TFile, type WorkspaceLeaf, setIcon } from "obsidian";
import { enterSends } from "./compose";
import type CommentsPlugin from "./main";
import { markerText, sortForFile, timeAgo, type Thread } from "./thread";

export const COMMENTS_VIEW_TYPE = "odd-comments";

type Mode = "page" | "all";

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

  render() {
    const root = this.contentEl;
    // Keep what's being typed (and where) across re-renders.
    const active = document.activeElement;
    const typing =
      active instanceof HTMLTextAreaElement && root.contains(active)
        ? { id: active.dataset.id, start: active.selectionStart, end: active.selectionEnd }
        : null;
    const scroll = root.scrollTop;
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
    tab("all", openCount ? `All open (${openCount})` : "All open");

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
      root.createDiv({ cls: "odd-comments-empty", text: "Open a page to see its comments." });
      return;
    }
    const head = root.createDiv({ cls: "odd-comments-head" });
    head.createDiv({ cls: "odd-comments-file", text: file ? file.basename : path });
    if (file) {
      const add = head.createEl("button", { cls: "odd-comments-add" });
      setIcon(add.createSpan(), "message-square-plus");
      add.createSpan({ text: file.extension === "md" ? "Comment on this page" : "Comment on this file" });
      add.onclick = () => void this.plugin.commentOnFile(file);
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
      root.createDiv({
        cls: "odd-comments-empty",
        text:
          file?.extension === "md"
            ? "No comments here. Select some text, right-click → Add comment (or use the button above)."
            : "No comments here."
      });
    }
    for (const t of open) this.card(root, t);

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
        for (const t of resolved) this.card(root, t);
      }
    }
  }

  private targetLabel(t: Thread): string {
    if (t.quote) return t.quote;
    if (t.anchor === "node") return "A card on the canvas";
    if (t.anchor === "marker") return "Part of the page";
    return t.path.endsWith(".md") ? "The whole page" : "The whole file";
  }

  private card(root: HTMLElement, t: Thread) {
    const card = root.createDiv({ cls: "odd-comment-card", attr: { "data-id": t.id } });
    card.toggleClass("is-focused", t.id === this.focusedId);
    card.toggleClass("is-resolved", Boolean(t.resolved));
    card.addEventListener("click", () => {
      if (this.focusedId === t.id) return;
      this.focusedId = t.id;
      for (const c of Array.from(root.querySelectorAll(".odd-comment-card.is-focused"))) c.removeClass("is-focused");
      card.addClass("is-focused");
    });

    const head = card.createDiv({ cls: "odd-comment-card-head" });
    const target = head.createDiv({ cls: "odd-comment-target" });
    target.toggleClass("is-quote", Boolean(t.quote));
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
    if (t.anchor !== "file") action("crosshair", "Show in the page", () => void this.plugin.jumpTo(t));
    if (t.resolved) action("rotate-ccw", "Reopen", () => void this.plugin.reopen(t.id));
    else action("check", "Resolve (done, hide it)", () => void this.plugin.resolve(t.id));

    if (!t.resolved && t.anchor === "marker" && this.fileText !== null && !this.fileText.includes(markerText(t.id))) {
      card.createDiv({
        cls: "odd-comments-hint",
        text: "The marked text was removed from the page (or isn't synced yet)."
      });
    }

    const now = new Date();
    for (const m of t.messages) {
      const msg = card.createDiv({ cls: "odd-comment-message" });
      const meta = msg.createDiv({ cls: "odd-comment-meta" });
      meta.createSpan({ cls: "odd-comment-author", text: m.author || "Someone" });
      meta.createSpan({
        cls: "odd-comment-time",
        text: timeAgo(m.at, now),
        attr: { "aria-label": m.at ? new Date(m.at).toLocaleString() : "" }
      });
      msg.createDiv({ cls: "odd-comment-text", text: m.text });
    }
    if (t.resolved) {
      card.createDiv({
        cls: "odd-comments-hint",
        text: `Resolved${t.resolved.by ? ` by ${t.resolved.by}` : ""} ${timeAgo(t.resolved.at, now)}.`
      });
      return;
    }

    const area = card.createEl("textarea", {
      cls: "odd-comment-reply",
      attr: { placeholder: "Reply… (Enter sends)", rows: "1", "data-id": t.id }
    });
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

  // ------------------------------------------------------------ all open

  private renderAll(root: HTMLElement) {
    const open = this.plugin.store.open();
    if (!open.length) {
      root.createDiv({ cls: "odd-comments-empty", text: "No open comments. All done!" });
      return;
    }
    const byFile = new Map<string, Thread[]>();
    for (const t of open) byFile.set(t.path, [...(byFile.get(t.path) ?? []), t]);
    const now = new Date();
    for (const path of [...byFile.keys()].sort((a, b) => a.localeCompare(b))) {
      const threads = byFile.get(path)!.sort((a, b) => a.created.localeCompare(b.created));
      const file = this.app.vault.getFileByPath(path);
      const group = root.createDiv({ cls: "odd-comments-group" });
      const title = group.createDiv({ cls: "odd-comments-group-title" });
      title.createSpan({ text: file ? file.basename : (path.split("/").pop() ?? path) });
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      if (folder) title.createSpan({ cls: "odd-comments-group-folder", text: folder });
      if (!file) title.createSpan({ cls: "odd-comments-group-folder", text: "(file missing)" });
      title.createSpan({ cls: "odd-comments-group-count", text: String(threads.length) });

      for (const t of threads) {
        const row = group.createDiv({ cls: "odd-comments-row" });
        const first = t.messages[0];
        const line = row.createDiv({ cls: "odd-comments-row-text" });
        line.createSpan({ cls: "odd-comment-author", text: `${first?.author || "Someone"}: ` });
        line.createSpan({ text: first?.text ?? "" });
        const meta = row.createDiv({ cls: "odd-comments-row-meta" });
        const last = t.messages[t.messages.length - 1];
        const replies = t.messages.length - 1;
        meta.setText(
          [replies ? `${replies} repl${replies === 1 ? "y" : "ies"}` : "", last ? timeAgo(last.at, now) : ""]
            .filter(Boolean)
            .join(" · ")
        );
        row.onclick = () => {
          void this.plugin.jumpTo(t).then(() => this.focusThread(t.id));
        };
      }
    }
  }
}
