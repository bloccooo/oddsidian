import { ButtonComponent, FileView, type TFile, type WorkspaceLeaf, setIcon } from "obsidian";
import { openWithDefaultApp, showInFolder } from "@oddsidian/shared/obsidian";
import { viewTypeForExtension } from "./registry";

export const OTHER_FILE_VIEW_TYPE = "odd-other-file";

/** Placeholder for files Obsidian can't show (psd, fbx, zip…): name, size, "open in its app". */
export class OtherFileView extends FileView {
  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  override getViewType() {
    return OTHER_FILE_VIEW_TYPE;
  }

  override getIcon() {
    return "file";
  }

  override getDisplayText() {
    return this.file?.name ?? "File";
  }

  /**
   * Only files nothing else can show. Obsidian keeps a tab's view when it accepts the next file,
   * so accepting everything would trap videos, code, csv… in this placeholder.
   */
  override canAcceptExtension(extension: string) {
    return viewTypeForExtension(this.app, extension) === null;
  }

  override async onLoadFile(file: TFile) {
    await super.onLoadFile(file);
    const el = this.contentEl;
    el.empty();
    el.addClass("odd-other-file");
    const card = el.createDiv({ cls: "odd-other-file-card" });
    setIcon(card.createDiv({ cls: "odd-other-file-icon" }), "file-question");
    card.createDiv({ cls: "odd-other-file-name", text: file.name });
    card.createDiv({
      cls: "odd-other-file-hint",
      text: "Obsidian can't show this kind of file. Double-click it in the file list to open it in its app."
    });
    const buttons = card.createDiv({ cls: "odd-other-file-buttons" });
    new ButtonComponent(buttons)
      .setButtonText("Open in its app")
      .setCta()
      .onClick(() => openWithDefaultApp(this.app, file.path));
    new ButtonComponent(buttons).setButtonText("Show in folder").onClick(() => showInFolder(this.app, file.path));
  }

  override async onUnloadFile(file: TFile) {
    this.contentEl.empty();
    await super.onUnloadFile(file);
  }
}
