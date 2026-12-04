import { HTML_VIEW_TYPE } from "@oddsidian/shared";
import { FileView, type TFile, type WorkspaceLeaf, debounce } from "obsidian";
import { CODE_VIEW_TYPE } from "../code/view";
import { IFRAME_SANDBOX, folderBaseUrl, withBaseHref } from "./srcdoc";

export { HTML_VIEW_TYPE };

/** Runs a self-contained HTML sketch as a page, in a sandboxed frame (no Node, no vault access). */
export class HtmlView extends FileView {
  private frame: HTMLIFrameElement | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  override getViewType() {
    return HTML_VIEW_TYPE;
  }

  override getIcon() {
    return "globe";
  }

  override getDisplayText() {
    return this.file?.name ?? "Page";
  }

  override canAcceptExtension(extension: string) {
    return extension === "html" || extension === "htm";
  }

  override async onOpen() {
    this.contentEl.addClass("odd-html-view");
    this.addAction("code", "Edit the code", () => {
      if (this.file) void this.leaf.setViewState({ type: CODE_VIEW_TYPE, state: { file: this.file.path } });
    });
    this.addAction("rotate-cw", "Reload", () => void this.render());
    // Saving the file (here or in another app) reloads the page.
    const reload = debounce(() => void this.render(), 300, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) reload();
      })
    );
  }

  override async onLoadFile(file: TFile) {
    await super.onLoadFile(file);
    await this.render();
  }

  override async onUnloadFile(file: TFile) {
    this.frame?.remove();
    this.frame = null;
    await super.onUnloadFile(file);
  }

  private async render() {
    const file = this.file;
    if (!file) return;
    let html: string;
    try {
      html = await this.app.vault.read(file);
    } catch (e) {
      console.error("[odd-files] couldn't read", file.path, e);
      this.frame?.remove();
      this.frame = null;
      this.contentEl.querySelector(".odd-html-error")?.remove();
      this.contentEl.createDiv({ cls: "odd-html-error", text: "Couldn't open this file. Try Reload (top right)." });
      return;
    }
    this.contentEl.querySelector(".odd-html-error")?.remove();
    const folder = file.parent?.path ?? "";
    const base = folderBaseUrl(this.app.vault.adapter.getResourcePath(folder === "/" ? "" : folder));
    this.frame?.remove();
    this.frame = this.contentEl.createEl("iframe", {
      cls: "odd-html-frame",
      attr: { sandbox: IFRAME_SANDBOX, title: file.name }
    });
    this.frame.srcdoc = withBaseHref(html, base);
  }
}
