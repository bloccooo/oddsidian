import { type Share, isShareExpired, isoDay } from "@oddsidian/shared";
import { ItemView, Menu, type TAbstractFile, TFolder, type WorkspaceLeaf, setIcon } from "obsidian";
import type SharePlugin from "./main";

export const SHARES_VIEW_TYPE = "odd-share-view";

/** The Shares side panel: every share with its link and content. Changes go through ⋯ → Settings. */
export class SharesView extends ItemView {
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
    return "cloud";
  }

  override async onOpen() {
    this.render();
  }

  /** Scrolls to these shares and flashes them. */
  highlight(slugs: string[]) {
    let first = true;
    for (const slug of slugs) {
      const card = this.contentEl.querySelector<HTMLElement>(`[data-share="${CSS.escape(slug)}"]`);
      if (!card) continue;
      if (first) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
      first = false;
      card.removeClass("is-highlighted");
      void card.offsetWidth; // restart the animation
      card.addClass("is-highlighted");
    }
  }

  render() {
    const root = this.contentEl;
    const scroll = root.scrollTop;
    root.empty();
    root.addClass("odd-share-view");

    if (!this.plugin.connection()) {
      const warn = root.createDiv({ cls: "odd-share-warning" });
      warn.createSpan({ text: "No links until the relay is set up. " });
      warn.createEl("a", { text: "Set up", href: "#" }).onclick = (e) => {
        e.preventDefault();
        this.plugin.openRelaySettings();
      };
    }

    const shares = this.plugin.store.all();
    if (shares.length === 0) root.createDiv({ cls: "odd-share-empty", text: "Nothing shared yet." });
    for (const share of shares) this.renderShare(root, share);
    root.scrollTop = scroll;
  }

  private renderShare(root: HTMLElement, share: Share) {
    const card = root.createDiv({ cls: "odd-share-card", attr: { "data-share": share.slug } });

    const head = card.createDiv({ cls: "odd-share-card-head" });
    setIcon(head.createSpan({ cls: "odd-share-cloud" }), "cloud");
    head.createDiv({ cls: "odd-share-name", text: share.name });
    if (isShareExpired(share, isoDay(new Date()))) head.createSpan({ cls: "odd-share-pill", text: "Expired" });
    button(head, "more-horizontal", "More", (e) => this.shareMenu(share, e));

    const link = this.plugin.linkFor(share);
    if (link) {
      const row = card.createDiv({ cls: "odd-share-link" });
      row.createSpan({ cls: "odd-share-url", text: link.replace(/^https?:\/\//, "") }).title = link;
      button(row, "copy", "Copy link", () => void this.plugin.copyLink(share));
      button(row, "external-link", "Open in the browser", () => window.open(link));
    }

    if (share.expires) {
      card.createDiv({ cls: "odd-share-expiry", text: `Link works until ${formatDay(share.expires)}` });
    }

    const list = card.createDiv({ cls: "odd-share-items" });
    for (const path of share.paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      const row = list.createDiv({ cls: "odd-share-item" });
      if (!file) row.addClass("is-missing");
      setIcon(row.createSpan({ cls: "odd-share-item-icon" }), file instanceof TFolder ? "folder" : "file");
      const name = row.createSpan({ cls: "odd-share-item-name", text: path });
      name.title = file ? path : `${path} (not in the vault anymore)`;
      name.onclick = () => this.openItem(file);
    }
  }

  private shareMenu(share: Share, e: MouseEvent) {
    const menu = new Menu();
    menu.addItem((i) =>
      i
        .setTitle("Settings")
        .setIcon("settings")
        .onClick(() => void this.plugin.editShare(share))
    );
    menu.addItem((i) =>
      i
        .setTitle("Delete")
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

/** `2027-01-15` → the visitor's local date format. */
function formatDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString();
}
