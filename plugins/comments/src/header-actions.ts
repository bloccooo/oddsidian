// A comment button in the header of every open file: "💬 N" when the file has open comments,
// else "add a comment".
import { type App, FileView, setIcon } from "obsidian";
import { COMMENTS_VIEW_TYPE } from "./view";

export class HeaderActions {
  private readonly buttons = new Map<FileView, HTMLElement>();

  constructor(
    private readonly app: App,
    /** Open comments on a file. */
    private readonly openCount: (path: string) => number,
    private readonly onClick: (view: FileView) => void
  ) {}

  /** Adds missing buttons and updates every count. */
  render() {
    const alive = new Set<FileView>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof FileView) || view.getViewType() === COMMENTS_VIEW_TYPE) return;
      alive.add(view);
      const count = view.file ? this.openCount(view.file.path) : 0;
      let el = this.buttons.get(view);
      if (!el) {
        el = view.addAction("message-square-plus", "Add comment", () => this.onClick(view));
        el.addClass("odd-comments-header-action");
        this.buttons.set(view, el);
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
    for (const view of [...this.buttons.keys()]) if (!alive.has(view)) this.buttons.delete(view);
  }

  destroy() {
    for (const el of this.buttons.values()) el.remove();
    this.buttons.clear();
  }
}
