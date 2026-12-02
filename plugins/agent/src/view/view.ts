// The chat panel (right sidebar).
import { type Component, ItemView, Keymap, setIcon, type WorkspaceLeaf } from "obsidian";
import { shorten } from "../chat/describe";
import type { Approval } from "../chat/session";
import type { Transcript } from "../chat/transcript";
import type AgentPlugin from "../main";
import { renderApprovalCard, renderSetupCard } from "./cards";
import { renderItem, type ItemContext } from "./items";

export const AGENT_VIEW_TYPE = "odd-agent-chat";

interface Rendered {
  el: HTMLElement;
  rev: number;
  component: Component | null;
}

export class AgentView extends ItemView {
  private titleEl!: HTMLElement;
  private bodyEl!: HTMLElement;
  private listEl!: HTMLElement;
  private workingEl!: HTMLElement;
  private bottomEl!: HTMLElement;
  private input!: HTMLTextAreaElement;
  private sendButton!: HTMLButtonElement;
  private stopButton!: HTMLButtonElement;
  private rendered = new Map<string, Rendered>();
  private renderedFor: Transcript | null = null;
  private expanded = new Set<string>();
  private frame = 0;
  private lastStatusKind = "";
  private shownApproval: Approval | null = null;
  private shownQueue = "";

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: AgentPlugin
  ) {
    super(leaf);
  }

  override getViewType() {
    return AGENT_VIEW_TYPE;
  }
  override getDisplayText() {
    return "Claude";
  }
  override getIcon() {
    return "bot";
  }

  override async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("odd-agent");

    const head = root.createDiv({ cls: "odd-agent-head" });
    this.titleEl = head.createDiv({ cls: "odd-agent-title" });
    const newChat = head.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "New chat" } });
    setIcon(newChat, "square-pen");
    newChat.onclick = () => this.plugin.newChat();

    this.bodyEl = root.createDiv({ cls: "odd-agent-body" });
    this.listEl = this.bodyEl.createDiv({ cls: "odd-agent-list" });
    this.workingEl = this.bodyEl.createDiv({ cls: "odd-agent-working", text: "Claude is working…" });
    this.bottomEl = root.createDiv({ cls: "odd-agent-bottom" });

    const composer = root.createDiv({ cls: "odd-agent-composer" });
    this.input = composer.createEl("textarea", { attr: { placeholder: "Ask Claude about this vault…", rows: "3" } });
    const buttons = composer.createDiv({ cls: "odd-agent-composer-buttons" });
    this.stopButton = buttons.createEl("button", { cls: "odd-agent-stop", attr: { "aria-label": "Stop (Esc)" } });
    setIcon(this.stopButton, "square");
    this.stopButton.onclick = () => void this.plugin.session.stop();
    this.sendButton = buttons.createEl("button", { cls: "mod-cta", attr: { "aria-label": "Send (Enter)" } });
    setIcon(this.sendButton, "arrow-up");
    this.sendButton.onclick = () => this.send();

    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.send();
      }
    });
    this.registerDomEvent(root, "keydown", (e) => {
      if (e.key === "Escape" && this.plugin.session.busy) {
        e.preventDefault();
        void this.plugin.session.stop();
      }
    });
    // Wikilinks in answers.
    this.registerDomEvent(this.listEl, "click", (e) => {
      const a = (e.target as HTMLElement).closest("a.internal-link");
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute("data-href") ?? a.getAttribute("href") ?? "";
      if (href) void this.app.workspace.openLinkText(href, "", Keymap.isModEvent(e));
    });

    this.render();
  }

  override async onClose() {
    window.cancelAnimationFrame(this.frame);
    this.clearList();
  }

  /** Something changed: redraw on the next frame (streaming sends many updates). */
  refresh() {
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private send() {
    if (this.plugin.status.kind !== "ready") return;
    const text = this.input.value;
    if (!text.trim()) return;
    this.input.value = "";
    this.plugin.session.send(text);
  }

  private clearList() {
    for (const r of this.rendered.values()) r.component?.unload();
    this.rendered.clear();
    this.listEl?.empty();
  }

  private render() {
    if (!this.bodyEl) return;
    const { session, status } = this.plugin;
    const t = session.transcript;
    const first = t.items.find((i) => i.kind === "user");
    this.titleEl.setText(first && first.kind === "user" ? shorten(first.text, 40) : "New chat");

    const ready = status.kind === "ready";
    if (!ready) {
      // Redraw the card only when the status changes (keeps the Check again button state).
      if (this.lastStatusKind !== status.kind || this.renderedFor !== null) {
        this.clearList();
        this.renderedFor = null;
        renderSetupCard(this.listEl, status, () => void this.plugin.checkSetup());
      }
    } else {
      if (this.renderedFor !== t) {
        this.clearList();
        this.renderedFor = t;
        if (t.items.length === 0) this.renderEmpty();
      }
      this.renderItems(t);
    }
    this.lastStatusKind = status.kind;

    this.workingEl.toggle(ready && session.busy && !session.approval);
    // Rebuilt only when it changes, so a half-typed "why not" isn't wiped by other updates.
    const approval = ready ? session.approval : null;
    const queue = ready ? session.queued.join("\n\u0000") : "";
    if (approval !== this.shownApproval || queue !== this.shownQueue) {
      this.shownApproval = approval;
      this.shownQueue = queue;
      this.bottomEl.empty();
      if (approval) renderApprovalCard(this.bottomEl, approval);
      if (queue) this.renderQueue();
    }

    this.input.disabled = !ready;
    this.sendButton.disabled = !ready;
    this.stopButton.toggle(session.busy);
  }

  private renderEmpty() {
    const empty = this.listEl.createDiv({ cls: "odd-agent-empty" });
    empty.createDiv({ text: "Ask Claude anything about this vault: find, sum up, tidy or write notes." });
    empty.createDiv({
      cls: "odd-agent-empty-hint",
      text: "It changes files without asking (the Sync panel shows what changed) and asks before running commands."
    });
  }

  private renderItems(t: Transcript) {
    const stick = this.bodyEl.scrollHeight - this.bodyEl.scrollTop - this.bodyEl.clientHeight < 40;
    if (t.items.length > 0) this.listEl.querySelector(".odd-agent-empty")?.remove();
    const ctx: ItemContext = {
      app: this.app,
      expanded: this.expanded,
      openFile: (path, newTab) => void this.app.workspace.openLinkText(path, "", newTab),
      rerender: (id) => {
        const r = this.rendered.get(id);
        if (r) r.rev = -1;
        this.render();
      }
    };
    for (const item of t.items) {
      let r = this.rendered.get(item.id);
      if (!r) {
        r = { el: this.listEl.createDiv(), rev: -1, component: null };
        this.rendered.set(item.id, r);
      }
      if (r.rev !== item.rev) {
        r.component?.unload();
        r.component = renderItem(r.el, item, ctx);
        r.rev = item.rev;
      }
    }
    if (stick) this.bodyEl.scrollTop = this.bodyEl.scrollHeight;
  }

  private renderQueue() {
    const queue = this.bottomEl.createDiv({ cls: "odd-agent-queue" });
    this.plugin.session.queued.forEach((text, i) => {
      const row = queue.createDiv({ cls: "odd-agent-queued" });
      row.createSpan({ cls: "odd-agent-queued-label", text: "Next: " });
      row.createSpan({ text: shorten(text, 60) });
      const remove = row.createEl("button", { cls: "clickable-icon", attr: { "aria-label": "Don't send" } });
      setIcon(remove, "x");
      remove.onclick = () => this.plugin.session.removeQueued(i);
    });
  }
}
