import { pluginMethod } from "@oddsidian/shared/obsidian";
import { ItemView, type Menu, TFile, TFolder, type ViewStateResult, type WorkspaceLeaf, debounce } from "obsidian";
import type GalleryPlugin from "./main";
import { renderImageGrid } from "./grid";
import { isImagePath, naturalCompare } from "./images";

export const GALLERY_VIEW_TYPE = "odd-gallery";

interface GalleryState {
  folder: string;
  recursive: boolean;
}

/** All the images of one folder in a scrollable grid. */
export class GalleryView extends ItemView {
  private state: GalleryState = { folder: "", recursive: false };
  /** Behaves like a page: clicking a file in the list replaces it, back/forward work. */
  override navigation = true;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: GalleryPlugin
  ) {
    super(leaf);
  }

  override getViewType() {
    return GALLERY_VIEW_TYPE;
  }

  override getIcon() {
    return "images";
  }

  override getDisplayText() {
    return this.state.folder ? `Gallery: ${this.state.folder.split("/").pop()}` : "Gallery";
  }

  override getState(): Record<string, unknown> {
    return { ...this.state };
  }

  override async setState(state: unknown, result: ViewStateResult) {
    const s = state as Partial<GalleryState> | null;
    this.state = {
      folder: typeof s?.folder === "string" ? s.folder : "",
      recursive: s?.recursive === true
    };
    await super.setState(state, result);
    this.render();
  }

  override async onOpen() {
    this.contentEl.addClass("odd-gallery-view");
    const rerender = debounce(() => this.render(), 300, true);
    const touches = (path: string) => this.inFolder(path);
    this.registerEvent(this.app.vault.on("create", (f) => touches(f.path) && rerender()));
    this.registerEvent(this.app.vault.on("delete", (f) => touches(f.path) && rerender()));
    this.registerEvent(this.app.vault.on("rename", (f, old) => (touches(f.path) || touches(old)) && rerender()));
    this.render();
  }

  /** The tab's ⋯ menu: with Odd Images, make the shown pictures smaller. */
  override onPaneMenu(menu: Menu, source: string) {
    super.onPaneMenu(menu, source);
    const makeSmaller = pluginMethod<(paths: string[]) => Promise<void>>(this.app, "makePicturesSmaller");
    if (!makeSmaller) return;
    menu.addItem((item) =>
      item
        .setTitle("Make pictures smaller")
        .setIcon("image-down")
        .setSection("action")
        .onClick(() => void makeSmaller(this.images().map((f) => f.path)))
    );
  }

  private inFolder(path: string): boolean {
    const folder = this.state.folder;
    if (!isImagePath(path)) return false;
    if (folder === "" || folder === "/") return this.state.recursive || !path.includes("/");
    if (!path.startsWith(`${folder}/`)) return false;
    return this.state.recursive || !path.slice(folder.length + 1).includes("/");
  }

  private images(): TFile[] {
    const folder = this.app.vault.getAbstractFileByPath(this.state.folder || "/");
    if (!(folder instanceof TFolder)) return [];
    const out: TFile[] = [];
    const walk = (f: TFolder) => {
      for (const child of f.children) {
        if (child instanceof TFile && isImagePath(child.path)) out.push(child);
        else if (child instanceof TFolder && this.state.recursive) walk(child);
      }
    };
    walk(folder);
    return out.sort((a, b) => naturalCompare(a.path, b.path));
  }

  private render() {
    const el = this.contentEl;
    el.empty();
    const images = this.images();

    const header = el.createDiv({ cls: "odd-gallery-header" });
    header.createDiv({ cls: "odd-gallery-title", text: this.state.folder || "Whole vault" });
    header.createDiv({
      cls: "odd-gallery-count",
      text: images.length === 1 ? "1 image" : `${images.length} images`
    });
    const controls = header.createDiv({ cls: "odd-gallery-controls" });

    const sub = controls.createEl("label", { cls: "odd-gallery-sub" });
    const box = sub.createEl("input", { attr: { type: "checkbox" } });
    box.checked = this.state.recursive;
    sub.appendText(" Include subfolders");
    box.onchange = () => {
      this.state.recursive = box.checked;
      this.app.workspace.requestSaveLayout();
      this.render();
    };

    const slider = controls.createEl("input", {
      cls: "odd-gallery-slider",
      attr: { type: "range", min: "80", max: "480", step: "20", "aria-label": "Thumbnail size" }
    });
    slider.value = String(this.plugin.thumbSize());
    slider.oninput = () => {
      this.plugin.setThumbSize(Number(slider.value));
      el.querySelector<HTMLElement>(".odd-gallery-grid")?.style.setProperty("--odd-gallery-size", `${slider.value}px`);
    };

    if (images.length === 0) {
      el.createDiv({ cls: "odd-gallery-empty", text: "No images in this folder." });
      return;
    }
    renderImageGrid(this.app, el, images, this.plugin.thumbSize());
  }
}
