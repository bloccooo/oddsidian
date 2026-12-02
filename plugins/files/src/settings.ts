import { type App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_CODE_EXTENSIONS, parseExtensionList } from "./code/languages";
import type OddFilesPlugin from "./main";

/** Shared with the team (data.json is committed to the vault). */
export interface OddFilesSettings {
  codeExtensions: string[];
  wrapLines: boolean;
  /** Opening a non-note file switches the right sidebar to the File info tab. */
  autoShowInfo: boolean;
}

export const DEFAULT_SETTINGS: OddFilesSettings = {
  codeExtensions: DEFAULT_CODE_EXTENSIONS,
  wrapLines: false,
  autoShowInfo: true
};

export class OddFilesSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: OddFilesPlugin
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;

    new Setting(containerEl).setName("Code and text files").setHeading();
    new Setting(containerEl)
      .setName("File types to open as code")
      .setDesc("File extensions, separated by spaces. Shared with the team. Restart Obsidian after changing this.")
      .addTextArea((t) => {
        t.setValue(s.codeExtensions.join(" ")).onChange(async (v) => {
          s.codeExtensions = parseExtensionList(v);
          await this.plugin.persistSettings();
        });
        t.inputEl.rows = 5;
        t.inputEl.addClass("odd-files-extensions");
      })
      .addExtraButton((b) =>
        b
          .setIcon("rotate-ccw")
          .setTooltip("Back to the default list")
          .onClick(async () => {
            s.codeExtensions = [...DEFAULT_CODE_EXTENSIONS];
            await this.plugin.persistSettings();
            this.display();
          })
      );
    new Setting(containerEl)
      .setName("Wrap long lines")
      .setDesc("Also available as a button at the top of every code file.")
      .addToggle((t) =>
        t.setValue(s.wrapLines).onChange(async (v) => {
          s.wrapLines = v;
          await this.plugin.persistSettings();
          this.plugin.refreshCodeViews();
        })
      );

    new Setting(containerEl).setName("File info").setHeading();
    new Setting(containerEl)
      .setName("Show file info automatically")
      .setDesc(
        "When you open a picture, video or other non-note file and the right sidebar is open, switch it to the " +
          "File info tab. Going back to a note puts the previous tab back. Shared with the team."
      )
      .addToggle((t) =>
        t.setValue(s.autoShowInfo).onChange(async (v) => {
          s.autoShowInfo = v;
          await this.plugin.persistSettings();
        })
      );
  }
}
