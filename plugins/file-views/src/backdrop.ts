import { type App, ItemView, type View } from "obsidian";
import { type Backdrop, BACKDROPS, backdropLabel, nextBackdrop, parseBackdrop } from "./backdrop-choice";

const STORAGE_KEY = "odd-file-views:backdrop";
/** Obsidian's own picture view (png, jpg, gif, webp…). */
const IMAGE_VIEW_TYPE = "image";

interface Target {
  el: HTMLElement;
  button: HTMLElement;
}

/**
 * The background behind transparent pictures and 3D models (page colour, checkerboard, black,
 * white), with a button at the top right of each such tab. One choice for every tab, remembered
 * on this device (local storage, not shared with the team).
 */
export class Backdrops {
  private current: Backdrop;
  private readonly targets = new Map<View, Target>();

  constructor(private readonly app: App) {
    this.current = parseBackdrop(app.loadLocalStorage(STORAGE_KEY));
  }

  /** Adds the button to a view and colours `el` (its content area by default). */
  attach(view: ItemView, el: HTMLElement = view.contentEl) {
    if (this.targets.has(view)) return;
    const button = view.addAction("paint-bucket", backdropLabel(this.current), () => this.cycle());
    this.targets.set(view, { el, button });
    this.paint(el);
  }

  detach(view: View) {
    const t = this.targets.get(view);
    if (!t) return;
    t.button.remove();
    t.el.removeClasses(BACKDROPS.map((b) => `odd-backdrop-${b}`));
    t.el.removeClass("odd-backdrop");
    this.targets.delete(view);
  }

  /** Obsidian's own picture tabs get the button too (checked whenever the layout changes). */
  watchImageViews(register: (unhook: () => void) => void) {
    const scan = () => {
      const open = new Set<View>(this.app.workspace.getLeavesOfType(IMAGE_VIEW_TYPE).map((leaf) => leaf.view));
      for (const view of open) if (view instanceof ItemView) this.attach(view);
      // Forget picture tabs that were closed or now show something else.
      for (const view of [...this.targets.keys()]) {
        if (view.getViewType() === IMAGE_VIEW_TYPE && !open.has(view)) this.detach(view);
      }
    };
    const ref = this.app.workspace.on("layout-change", scan);
    this.app.workspace.onLayoutReady(scan);
    register(() => {
      this.app.workspace.offref(ref);
      for (const view of [...this.targets.keys()]) if (view.getViewType() === IMAGE_VIEW_TYPE) this.detach(view);
    });
  }

  private cycle() {
    this.current = nextBackdrop(this.current);
    this.app.saveLocalStorage(STORAGE_KEY, this.current);
    for (const t of this.targets.values()) {
      this.paint(t.el);
      t.button.setAttr("aria-label", backdropLabel(this.current));
    }
  }

  private paint(el: HTMLElement) {
    el.removeClasses(BACKDROPS.map((b) => `odd-backdrop-${b}`));
    el.addClasses(["odd-backdrop", `odd-backdrop-${this.current}`]);
  }
}
