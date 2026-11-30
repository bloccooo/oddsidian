import { type Share, isShareExpired, isoDay, shortCommit } from "@oddsidian/shared";
import { ItemView, Menu, type TAbstractFile, TFolder, type WorkspaceLeaf, setIcon } from "obsidian";
import type SharePlugin from "./main";

export const SHARES_VIEW_TYPE = "odd-share-view";

/** The Shares side panel: every share, its link, items and expiry. */
export class SharesView extends ItemView {
  private focused: string | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: SharePlugin
  ) {
    super(leaf);
  }

  getViewType() {
    return SHARES_VIEW_TYPE;
  }

  getDisplayText() {
    return "Shares";
  }

  override getIcon() {
    return "globe";
  }

  override async onOpen() {
    this.registerEvent(this.app.workspace.on("file-open", () => this.render()));
    this.render();
  }

  /** Highlights a share (just created or added to) on the next render. */
  focus(slug: string) {
    this.focused = slug;
  }

  render() {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("odd-share-view");

    const top = root.createDiv({ cls: "odd-share-top" });
    top.createDiv({ cls: "odd-share-title", text: "Shares" });
    const active = this.app.workspace.getActiveFile();
    if (active) {
      button(top, "plus", "Share this page", () => void this.plugin.shareItems([active.path]));
    }
    button(top, "upload-cloud", "Publish now: the relay gets the latest pushed version", () => {
      void this.plugin.publishNow(true);
    });

    this.renderRelay(root);

    const shares = this.plugin.store.all();
    if (shares.length === 0) {
      root.createDiv({
        cls: "odd-share-empty",
        text: "Nothing is shared yet. Right-click a page, file or folder → Share…"
      });
    }
    for (const share of shares) this.renderShare(root, share);
    root.scrollTop = scroll;

    if (this.focused) {
      root.querySelector(`[data-share="${CSS.escape(this.focused)}"]`)?.scrollIntoView({ block: "nearest" });
      this.focused = null;
    }
  }

  private renderRelay(root: HTMLElement) {
    const el = root.createDiv({ cls: "odd-share-relay" });
    const c = this.plugin.connection();
    if (!c) {
      el.addClass("mod-warning");
      el.createSpan({ text: "Relay features are off or not set up, so there are no links yet. " });
      el.createEl("a", { text: "Set up", href: "#" }).onclick = (e) => {
        e.preventDefault();
        this.plugin.openRelaySettings();
      };
      return;
    }
    const st = this.plugin.relayState;
    if (!st) {
      el.setText(`Relay: ${c.url.replace(/^https?:\/\//, "")}`);
    } else if (st.error) {
      el.addClass("mod-warning");
      el.setText(`Relay problem: ${st.error}`);
    } else if (st.status?.head) {
      const when = st.status.pulledAt ? timeAgo(new Date(st.status.pulledAt)) : "";
      el.setText(`Published up to ${shortCommit(st.status.head)}${when ? `, ${when}` : ""}.`);
    } else {
      el.setText("The relay is getting a first copy of the vault…");
    }
  }

  private renderShare(root: HTMLElement, share: Share) {
    const card = root.createDiv({ cls: "odd-share-card", attr: { "data-share": share.slug } });
    if (this.focused === share.slug) card.addClass("is-focused");
    const expired = isShareExpired(share, isoDay(new Date()));

    const head = card.createDiv({ cls: "odd-share-card-head" });
    head.createDiv({ cls: "odd-share-name", text: share.name });
    if (expired) head.createSpan({ cls: "odd-share-pill", text: "Expired" });
    button(head, "more-horizontal", "More", (e) => this.shareMenu(share, e));

    const link = this.plugin.linkFor(share);
    const linkRow = card.createDiv({ cls: "odd-share-link" });
    if (link) {
      linkRow.createSpan({ cls: "odd-share-url", text: link.replace(/^https?:\/\//, "") }).title = link;
      button(linkRow, "copy", "Copy link", () => void this.plugin.copyLink(share));
      button(linkRow, "external-link", "Open in the browser", () => window.open(link));
    } else {
      linkRow.createSpan({ cls: "odd-share-muted", text: "No link until relay features are set up." });
    }

    const exp = card.createDiv({ cls: "odd-share-expiry" });
    exp.createSpan({ text: "Link works until " });
    const date = exp.createEl("input", { type: "date" });
    date.value = share.expires ?? "";
    date.onchange = () => void this.plugin.setExpiry(share, date.value || null);
    if (!share.expires) exp.createSpan({ cls: "odd-share-muted", text: " (no end date)" });

    const list = card.createDiv({ cls: "odd-share-items" });
    if (share.paths.length === 0) list.createDiv({ cls: "odd-share-muted", text: "Empty: add pages to it." });
    for (const path of share.paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      const row = list.createDiv({ cls: "odd-share-item" });
      if (!file) row.addClass("is-missing");
      setIcon(row.createSpan({ cls: "odd-share-item-icon" }), file instanceof TFolder ? "folder" : "file");
      const name = row.createSpan({ cls: "odd-share-item-name", text: path });
      name.title = file ? path : `${path} (not in the vault anymore)`;
      name.onclick = () => this.openItem(file);
      button(row, "x", "Stop sharing this", () => void this.plugin.removePath(share.slug, path));
    }

    const active = this.app.workspace.getActiveFile();
    if (active && !share.paths.some((p) => active.path === p || active.path.startsWith(`${p}/`))) {
      const add = card.createDiv({ cls: "odd-share-add" });
      add.setText(`+ Add “${active.basename}”`);
      add.onclick = () => void this.plugin.shareItems([active.path]);
    }
  }

  private shareMenu(share: Share, e: MouseEvent) {
    const menu = new Menu();
    menu.addItem((i) =>
      i
        .setTitle("Rename")
        .setIcon("pencil")
        .onClick(() => void this.plugin.rename(share))
    );
    menu.addItem((i) =>
      i
        .setTitle("Make a new link (the old one stops working)")
        .setIcon("refresh-cw")
        .onClick(() => void this.plugin.resetLink(share))
    );
    menu.addItem((i) =>
      i
        .setTitle("Stop sharing")
        .setIcon("trash")
        .setWarning(true)
        .onClick(() => void this.plugin.deleteShare(share))
    );
    menu.showAtMouseEvent(e);
  }

  private openItem(file: TAbstractFile | null) {
    if (!file) return;
    if (file instanceof TFolder) {
      // Private: the file explorer's reveal (guarded).
      const explorer = this.app.workspace.getLeavesOfType("file-explorer")[0]?.view as
        { revealInFolder?: (f: TAbstractFile) => void } | undefined;
      explorer?.revealInFolder?.(file);
      return;
    }
    void this.app.workspace.openLinkText(file.path, "", false);
  }
}

function button(parent: HTMLElement, icon: string, label: string, onClick: (e: MouseEvent) => void) {
  const el = parent.createEl("button", { cls: "clickable-icon odd-share-icon-btn", attr: { "aria-label": label } });
  setIcon(el, icon);
  el.onclick = (e) => {
    e.stopPropagation();
    onClick(e);
  };
  return el;
}

function timeAgo(d: Date): string {
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return d.toLocaleDateString();
}
