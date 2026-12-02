// What makes conflict mode impossible to miss: a bar across the top of the window, an orange
// frame around the workspace (body class), and a banner on every open conflicted file.
import { type App, FileView, setIcon } from "obsidian";
import { progressText } from "./labels";
import type { ConflictSession } from "./session";

export const MODE_CLASS = "odd-conflict-mode";

export interface ModeActions {
  open: () => void;
  cancel: () => void;
}

export class ConflictModeUi {
  private bar: HTMLElement | null = null;
  private readonly banners = new Set<HTMLElement>();

  constructor(
    private readonly app: App,
    private readonly actions: ModeActions
  ) {}

  update(session: ConflictSession, busy: string | null): void {
    document.body.toggleClass(MODE_CLASS, session.active);
    if (!session.active) {
      this.destroy();
      return;
    }
    this.renderBar(session, busy);
    this.renderBanners(session);
  }

  destroy(): void {
    document.body.removeClass(MODE_CLASS);
    this.bar?.remove();
    this.bar = null;
    for (const b of this.banners) b.remove();
    this.banners.clear();
  }

  private renderBar(session: ConflictSession, busy: string | null) {
    if (!this.bar) {
      this.bar = createDiv({ cls: "odd-conflict-bar" });
      // Private DOM: above the tabs, inside the app container; fixed on top of the page otherwise.
      const container = document.body.querySelector(".app-container");
      if (container) container.prepend(this.bar);
      else {
        this.bar.addClass("is-floating");
        document.body.prepend(this.bar);
      }
    }
    const bar = this.bar;
    bar.empty();
    setIcon(bar.createSpan({ cls: "odd-conflict-bar-icon" }), "alert-triangle");
    bar.createSpan({ cls: "odd-conflict-bar-title", text: `Combining your changes with ${session.teammates}'s` });
    bar.createSpan({
      cls: "odd-conflict-bar-progress",
      text: busy ? `${busy}…` : `${progressText(session.left, session.files.length)} · syncing is paused`
    });
    const actions = bar.createDiv({ cls: "odd-conflict-bar-actions" });
    const open = actions.createEl("button", { text: session.done ? "Finish" : "Continue", cls: "mod-cta" });
    open.onclick = () => this.actions.open();
    const cancel = actions.createEl("button", { text: "Cancel everything" });
    cancel.disabled = busy !== null;
    cancel.onclick = () => this.actions.cancel();
  }

  /** A banner at the top of every open tab showing a conflicted file. */
  private renderBanners(session: ConflictSession) {
    const keep = new Set<HTMLElement>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof FileView)) return;
      const existing = view.containerEl.querySelector<HTMLElement>(":scope > .odd-conflict-banner");
      const file = view.file ? session.file(view.file.path) : undefined;
      if (!file) {
        existing?.remove();
        return;
      }
      const banner = existing ?? createDiv({ cls: "odd-conflict-banner" });
      if (!existing) view.containerEl.insertBefore(banner, view.contentEl);
      banner.empty();
      setIcon(banner.createSpan({ cls: "odd-conflict-banner-icon" }), "alert-triangle");
      banner.createSpan({
        text:
          `${file.teammate.trim() || "A teammate"} changed this file too. Choose which version to keep before syncing; ` +
          "edits made here now will need another look."
      });
      banner.createEl("button", { text: "Resolve it", cls: "mod-cta" }).onclick = () => this.actions.open();
      keep.add(banner);
    });
    for (const b of this.banners) if (!keep.has(b)) b.remove();
    this.banners.clear();
    for (const b of keep) this.banners.add(b);
  }
}
