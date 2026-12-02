import { FileView, type TFile, type WorkspaceLeaf, debounce } from "obsidian";
import type { Backdrops } from "../backdrop";
import { CODE_VIEW_TYPE } from "../code/view";

export const SVG_VIEW_TYPE = "odd-svg";

/**
 * Shows an SVG file as a picture, with a button to its code. Shown as an `<img>` (not inlined in
 * the page), so scripts or links inside the SVG never run.
 */
export class SvgView extends FileView {
  private img: HTMLImageElement | null = null;
  private actualSize = false;

  private stage: HTMLElement | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly backdrops: Backdrops
  ) {
    super(leaf);
  }

  override getViewType() {
    return SVG_VIEW_TYPE;
  }

  override getIcon() {
    return "image";
  }

  override getDisplayText() {
    return this.file?.name ?? "Picture";
  }

  override canAcceptExtension(extension: string) {
    return extension === "svg";
  }

  override async onOpen() {
    this.contentEl.addClass("odd-svg-view");
    this.stage = this.contentEl.createDiv({ cls: "odd-svg-stage" });
    this.backdrops.attach(this, this.stage);
    this.addAction("code", "Edit the code", () => {
      if (this.file) void this.leaf.setViewState({ type: CODE_VIEW_TYPE, state: { file: this.file.path } });
    });
    // Saving the file (in the code view or another app) reloads the picture.
    const reload = debounce(() => this.render(), 300, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) reload();
      })
    );
  }

  override async onClose() {
    this.backdrops.detach(this);
  }

  override async onLoadFile(file: TFile) {
    await super.onLoadFile(file);
    this.actualSize = false;
    this.render();
  }

  override async onUnloadFile(file: TFile) {
    this.stage?.empty();
    this.img = null;
    await super.onUnloadFile(file);
  }

  private render() {
    const file = this.file;
    const stage = this.stage;
    if (!file || !stage) return;
    stage.empty();
    // The resource URL changes with the file's modified time, so a saved file isn't cached.
    this.img = stage.createEl("img", {
      cls: "odd-svg-img",
      attr: { src: this.app.vault.getResourcePath(file), alt: file.name, draggable: "false" }
    });
    this.img.onerror = () => {
      stage.empty();
      stage.createDiv({
        cls: "odd-svg-error",
        text: "This picture can't be shown. The file may be broken: use the code button (top right) to look at it."
      });
    };
    // Click: actual size ↔ fit the window (the cursor shows which).
    stage.toggleClass("is-actual-size", this.actualSize);
    stage.onclick = () => {
      this.actualSize = !this.actualSize;
      stage.toggleClass("is-actual-size", this.actualSize);
    };
  }
}
