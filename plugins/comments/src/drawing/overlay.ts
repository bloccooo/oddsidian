// Drawings over Obsidian's own picture tabs. Its view (type "image") is a `.image-container`
// holding an `<img>` (centred, at most the tab's width): a layer is placed exactly over the
// picture, with every open thread's drawing, and an eye button in the tab's header to hide them.
import { type App, FileView, Notice, setIcon } from "obsidian";
import { DrawSession, type DrawSessionHost } from "./editor";
import { drawingSvg, renderShapes, setViewBox, svgEl } from "./render";
import type { Drawing } from "./shapes";

/** Obsidian's picture view. */
export const IMAGE_VIEW_TYPE = "image";

export interface OverlayHost {
  app: App;
  /** Open threads with a drawing on this file, oldest first. */
  drawingsFor(path: string): { id: string; drawing: Drawing }[];
  /** Saves a new thread with this drawing; false if it didn't happen. */
  postDrawing(path: string, drawing: Drawing, text: string): Promise<boolean>;
}

/** The layer over one picture tab. */
class PictureOverlay {
  readonly layer: HTMLDivElement;
  private readonly svg: SVGSVGElement;
  private eye: HTMLElement | null = null;
  /** Eye button state: for this tab only, forgotten when it's closed or shows another file. */
  private hidden = false;
  private path: string | null = null;
  private img: HTMLImageElement | null = null;
  private renderKey = "";
  private readonly resize = new ResizeObserver(() => this.place());
  private readonly mutations: MutationObserver;

  constructor(
    private readonly host: OverlayHost,
    readonly view: FileView
  ) {
    this.layer = view.contentEl.ownerDocument.createElement("div");
    this.layer.className = "odd-drawing-layer";
    this.svg = drawingSvg(this.layer, "odd-drawing-threads", 1, 1);
    // Obsidian rebuilds the content when the tab shows another file, and adds the <img> later.
    this.mutations = new MutationObserver((list) => {
      const ours = list.every(
        (m) =>
          this.layer.contains(m.target) ||
          [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)].every((n) => n === this.layer)
      );
      if (!ours) this.sync();
    });
    this.mutations.observe(view.contentEl, { childList: true, subtree: true });
  }

  /** Finds the picture, puts the layer over it and draws what's needed. */
  sync() {
    const path = this.view.file?.path ?? null;
    if (path !== this.path) {
      this.path = path;
      this.hidden = false;
      this.renderKey = "";
    }
    const img = this.view.contentEl.querySelector<HTMLImageElement>(".image-container img");
    if (img !== this.img) {
      if (this.img) this.resize.unobserve(this.img);
      this.img = img;
      this.renderKey = "";
      if (img) {
        this.resize.observe(img);
        img.addEventListener("load", () => this.sync());
      }
    }
    if (!img?.parentElement || !path) {
      this.layer.detach();
      this.updateEye(0);
      return;
    }
    const container = img.parentElement;
    container.addClass("odd-drawing-container");
    if (this.layer.parentElement !== container) container.appendChild(this.layer);
    this.place();
    this.render();
  }

  /** Same box as the picture (it scrolls with it: same container). */
  private place() {
    const img = this.img;
    if (!img) return;
    this.layer.style.left = `${img.offsetLeft}px`;
    this.layer.style.top = `${img.offsetTop}px`;
    this.layer.style.width = `${img.offsetWidth}px`;
    this.layer.style.height = `${img.offsetHeight}px`;
  }

  private render() {
    const img = this.img;
    const items = this.path ? this.host.drawingsFor(this.path) : [];
    this.updateEye(items.length);
    this.svg.toggleClass("is-hidden", this.hidden);
    if (!img?.naturalWidth) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const key = `${w}x${h}:${items.map((i) => i.id).join(",")}`;
    if (key === this.renderKey) return;
    this.renderKey = key;
    setViewBox(this.svg, w, h);
    this.svg.empty();
    for (const item of items) renderShapes(svgEl(this.svg, "g", { "data-id": item.id }), item.drawing.shapes, w, h);
  }

  /** Store changed (a drawing posted, resolved…): redraw. */
  refresh() {
    this.sync();
  }

  private updateEye(count: number) {
    if (!count) {
      this.eye?.remove();
      this.eye = null;
      return;
    }
    if (!this.eye) {
      this.eye = this.view.addAction("eye", "Hide drawings", () => {
        this.hidden = !this.hidden;
        this.render();
      });
      this.eye.addClass("odd-drawing-eye");
    }
    setIcon(this.eye, this.hidden ? "eye-off" : "eye");
    const what = count === 1 ? "the drawing" : `${count} drawings`;
    this.eye.setAttr("aria-label", this.hidden ? `Show ${what}` : `Hide ${what}`);
  }

  /** Other drawings fade while drawing a new one. */
  setDimmed(dimmed: boolean) {
    this.svg.toggleClass("is-dimmed", dimmed);
  }

  /** The picture once it has loaded (the tab may have just been opened). */
  async loaded(): Promise<HTMLImageElement | null> {
    for (let i = 0; i < 50; i++) {
      this.sync();
      const img = this.img;
      if (img?.complete && img.naturalWidth && this.layer.isConnected) return img;
      await new Promise((r) => window.setTimeout(r, 100));
    }
    return null;
  }

  destroy() {
    this.mutations.disconnect();
    this.resize.disconnect();
    this.layer.parentElement?.removeClass("odd-drawing-container");
    this.layer.remove();
    this.eye?.remove();
  }
}

/** Every picture tab's layer, and the drawing being made (one at a time). */
export class DrawingOverlays implements DrawSessionHost {
  private readonly overlays = new Map<FileView, PictureOverlay>();
  private session: DrawSession | null = null;

  constructor(private readonly host: OverlayHost) {}

  get app(): App {
    return this.host.app;
  }

  /** Follows open picture tabs (call on layout changes, file opens and store changes). */
  refresh() {
    const open = new Set<FileView>();
    for (const leaf of this.app.workspace.getLeavesOfType(IMAGE_VIEW_TYPE)) {
      const view = leaf.view;
      if (!(view instanceof FileView)) continue;
      open.add(view);
      let overlay = this.overlays.get(view);
      if (!overlay) {
        overlay = new PictureOverlay(this.host, view);
        this.overlays.set(view, overlay);
      }
      overlay.refresh();
    }
    for (const [view, overlay] of [...this.overlays]) {
      if (open.has(view)) continue;
      overlay.destroy();
      this.overlays.delete(view);
    }
    // Drawing in a tab that was closed, or that now shows another file.
    const s = this.session;
    if (s && (!open.has(s.view) || s.view.file?.path !== s.path)) void s.abandon();
  }

  /** Starts draw mode on a picture tab. */
  async begin(view: FileView, text: string) {
    if (this.session) {
      if (this.session.view === view && this.session.path === view.file?.path) return;
      await this.session.cancel();
      if (this.session) return;
    }
    this.refresh();
    const overlay = this.overlays.get(view);
    const img = await overlay?.loaded();
    const file = view.file;
    if (!overlay || !img || !file) {
      new Notice("Couldn't open the picture for drawing.");
      return;
    }
    this.session = new DrawSession(this, view, file.path, overlay.layer, img.naturalWidth, img.naturalHeight, text);
    overlay.setDimmed(true);
  }

  post(path: string, drawing: Drawing, text: string): Promise<boolean> {
    return this.host.postDrawing(path, drawing, text);
  }

  ended(session: DrawSession) {
    if (this.session !== session) return;
    this.session = null;
    this.overlays.get(session.view)?.setDimmed(false);
  }

  destroy() {
    this.session?.end();
    for (const overlay of this.overlays.values()) overlay.destroy();
    this.overlays.clear();
  }
}
