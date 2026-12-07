// Opening a saved sketch again: a pencil button when hovering it in a note, and in the tab
// showing the file.
import { type App, FileView, MarkdownView, Notice, type Plugin, TFile, setIcon } from "obsidian";
import { SketchModal } from "../editor/modal";
import { isSketch, readSketch, writeSketch } from "../sketch/file";

export async function editSketch(app: App, file: TFile) {
  const sketch = readSketch(await app.vault.read(file));
  if (!sketch) {
    new Notice("This picture can't be edited as a sketch.");
    return;
  }
  new SketchModal(app, {
    sketch,
    action: "Save",
    save: async (next) => {
      await app.vault.modify(file, writeSketch(next));
      refreshPictures(app, file);
    }
  }).open();
}

/** Pictures already on screen may keep showing the old version: point them at the new one. */
function refreshPictures(app: App, file: TFile) {
  window.setTimeout(() => {
    const url = app.vault.getResourcePath(file);
    const base = url.split("?")[0]!;
    app.workspace.iterateAllLeaves((leaf) => {
      for (const img of Array.from(leaf.view.containerEl.querySelectorAll("img"))) {
        if (img.src.split("?")[0] === base && img.src !== url) img.src = url;
      }
    });
  }, 100);
}

export class EditButtons {
  private button: HTMLElement | null = null;
  private img: HTMLImageElement | null = null;
  private file: TFile | null = null;
  /** path → (modification time, is a sketch), so a file is only read when it changed. */
  private readonly known = new Map<string, { mtime: number; sketch: boolean }>();
  private readonly actions = new Map<FileView, HTMLElement>();

  constructor(private readonly plugin: Plugin) {}

  load() {
    const { plugin } = this;
    const { app } = plugin;
    const button = document.body.createEl("button", {
      cls: "odd-sketch-edit",
      attr: { "aria-label": "Edit sketch" }
    });
    setIcon(button, "pencil");
    button.onclick = () => {
      const file = this.file;
      this.hide();
      if (file) void editSketch(app, file);
    };
    this.button = button;
    plugin.register(() => button.remove());
    plugin.register(() => this.actions.forEach((el) => el.remove()));

    plugin.registerDomEvent(document, "mouseover", (e) => void this.hover(e.target));
    plugin.registerDomEvent(document, "scroll", () => this.hide(), true);
    plugin.registerEvent(app.workspace.on("layout-change", () => void this.tabActions()));
    plugin.registerEvent(app.workspace.on("file-open", () => void this.tabActions()));
    app.workspace.onLayoutReady(() => void this.tabActions());
  }

  private async isSketchFile(file: TFile): Promise<boolean> {
    if (file.extension !== "svg") return false;
    const known = this.known.get(file.path);
    if (known?.mtime === file.stat.mtime) return known.sketch;
    const sketch = isSketch(await this.plugin.app.vault.cachedRead(file));
    this.known.set(file.path, { mtime: file.stat.mtime, sketch });
    return sketch;
  }

  /** The sketch file behind a picture embedded in a note. */
  private embedded(img: HTMLImageElement): TFile | null {
    const { app } = this.plugin;
    const src = img.closest(".internal-embed")?.getAttribute("src")?.split("|")[0]?.split("#")[0];
    if (!src) return null;
    let from = "";
    app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(img)) from = leaf.view.file?.path ?? "";
    });
    const file = app.metadataCache.getFirstLinkpathDest(src, from);
    return file instanceof TFile ? file : null;
  }

  private async hover(target: EventTarget | null) {
    if (target === this.button || this.button?.contains(target as Node)) return;
    if (!(target instanceof HTMLImageElement)) {
      if (target !== this.img) this.hide();
      return;
    }
    const file = this.embedded(target);
    this.img = target;
    if (!file || !(await this.isSketchFile(file)) || this.img !== target) {
      if (this.img === target) this.hide();
      return;
    }
    this.file = file;
    const r = target.getBoundingClientRect();
    const button = this.button!;
    button.style.left = `${r.left + 8}px`;
    button.style.top = `${r.top + 8}px`;
    button.addClass("is-visible");
  }

  private hide() {
    this.img = null;
    this.file = null;
    this.button?.removeClass("is-visible");
  }

  private async tabActions() {
    const { app } = this.plugin;
    const views: FileView[] = [];
    app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof FileView) views.push(leaf.view);
    });
    for (const view of views) {
      const file = view.file;
      const wanted = file ? await this.isSketchFile(file) : false;
      const has = this.actions.get(view);
      if (wanted && !has?.isConnected) {
        this.actions.set(
          view,
          view.addAction("pencil", "Edit sketch", () => view.file && void editSketch(app, view.file))
        );
      } else if (!wanted && has) {
        has.remove();
        this.actions.delete(view);
      }
    }
    for (const [view, el] of this.actions) {
      if (!views.includes(view)) {
        el.remove();
        this.actions.delete(view);
      }
    }
  }
}
