import { pluginMethod } from "@oddsidian/shared/obsidian";
import { ItemView, type Menu, TFile, TFolder, type ViewStateResult, type WorkspaceLeaf, debounce } from "obsidian";
import type GalleryPlugin from "./main";
import { GRID_BATCH, renderImageGrid } from "./grid";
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
    // Waits for a quiet second: a sync adding hundreds of pictures redraws once, not every few files.
    const rerender = debounce(() => this.render(), 1000, true);
    const touches = (path: string) => this.inFolder(path) || this.isShownFolder(path);
    this.registerEvent(this.app.vault.on("create", (f) => touches(f.path) && rerender()));
    this.registerEvent(this.app.vault.on("delete", (f) => touches(f.path) && rerender()));
    this.registerEvent(
      this.app.vault.on("rename", (f, old) => {
        if (f instanceof TFolder && this.followRename(old, f.path)) this.render();
        else if (touches(f.path) || touches(old)) rerender();
      })
    );
    this.render();
  }

  /** The shown folder (or one of its parents) was renamed or moved: keep showing it. */
  private followRename(oldPath: string, newPath: string): boolean {
    const folder = this.state.folder;
    if (!folder || (folder !== oldPath && !folder.startsWith(`${oldPath}/`))) return false;
    this.state.folder = newPath + folder.slice(oldPath.length);
    this.app.workspace.requestSaveLayout();
    // The tab title (private API, guarded): otherwise it keeps the old name until reopened.
    (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
    return true;
  }

  private isShownFolder(path: string): boolean {
    return path === this.state.folder;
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
    // Redraws keep the scroll position and the pictures already shown ("Show more").
    const scroll = el.scrollTop;
    const shown = Math.max(GRID_BATCH, el.querySelectorAll(".odd-gallery-tile").length);
    el.empty();
    const folder = this.app.vault.getAbstractFileByPath(this.state.folder || "/");
    const images = this.images();

    const header = el.createDiv({ cls: "odd-gallery-header" });
    header.createDiv({ cls: "odd-gallery-title", text: this.state.folder || "Whole vault" });
    if (!(folder instanceof TFolder)) {
      el.createDiv({ cls: "odd-gallery-empty", text: "This folder was moved or deleted." });
      return;
    }
    header.createDiv({
      cls: "odd-gallery-count",
      text: images.length === 1 ? "1 image" : `${images.length.toLocaleString()} images`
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
      const below = this.state.recursive ? 0 : countImages(folder);
      el.createDiv({
        cls: "odd-gallery-empty",
        text:
          below > 0
            ? `No pictures directly in this folder. Turn on Include subfolders to see ${below === 1 ? "the 1 picture" : `${below.toLocaleString()} pictures`} in its subfolders.`
            : "No images in this folder."
      });
      return;
    }
    renderImageGrid(this.app, el, images, this.plugin.thumbSize(), shown);
    el.scrollTop = scroll;
  }
}

/** Pictures in a folder and all its subfolders. */
function countImages(folder: TFolder): number {
  let n = 0;
  for (const child of folder.children) {
    if (child instanceof TFile && isImagePath(child.path)) n++;
    else if (child instanceof TFolder) n += countImages(child);
  }
  return n;
}
