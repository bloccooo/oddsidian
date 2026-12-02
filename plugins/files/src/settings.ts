import { settingsHowItWorks, settingsIntro, toggleSetting } from "@oddsidian/shared/obsidian";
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
    const { containerEl: el } = this;
    el.empty();
    const s = this.plugin.settings;
    settingsIntro(
      el,
      "Odd Files",
      "Opens more kinds of files inside Obsidian (code, spreadsheets, SVG, 3D models, HTML, Figma links) " +
        "and shows a File info tab in the right sidebar."
    );

    new Setting(el).setName("Code and text files").setHeading();
    new Setting(el)
      .setName("File types to open as code")
      .setDesc("File extensions, separated by spaces. Restart Obsidian after changing this. Shared with the team.")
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
    toggleSetting(
      el,
      "Wrap long lines",
      "Also a button at the top of every code file. Shared with the team.",
      s.wrapLines,
      async (v) => {
        s.wrapLines = v;
        await this.plugin.persistSettings();
        this.plugin.refreshCodeViews();
      }
    );

    new Setting(el).setName("File info").setHeading();
    toggleSetting(
      el,
      "Show file info automatically",
      "When you open a picture, video or other non-note file and the right sidebar is open, switch it to the " +
        "File info tab. Going back to a note puts the previous tab back. Shared with the team.",
      s.autoShowInfo,
      async (v) => {
        s.autoShowInfo = v;
        await this.plugin.persistSettings();
      }
    );

    settingsHowItWorks(el, [
      [
        "Code and text files",
        "Open in an editor with colours and line numbers. ⌘-click (Ctrl-click) adds a cursor, ⌘D (Ctrl+D) selects the next match."
      ],
      [
        "Spreadsheets",
        "Excel, OpenOffice and CSV files show as a table: select cells and copy them. To change one, " +
          "double-click it in the file list to open it in its own app."
      ],
      ["SVG pictures", "Show as a picture. The code button at the top opens their code, Show the picture goes back."],
      [
        "3D models",
        "GLB, glTF, FBX, OBJ, STL and DAE files open in a viewer: drag to turn around, scroll to zoom, " +
          "right-drag to move. ↺ goes back to the start."
      ],
      [
        "Background behind pictures",
        "The paint bucket at the top right of pictures, SVGs and 3D models switches the background: page colour, " +
          "checkerboard, black or white. Handy for transparent pictures."
      ],
      ["HTML pages", "Open as a live page, handy for small sketches and prototypes."],
      [
        "Figma links",
        "Right-click a folder → New Figma link and paste the link: the file shows Figma's live preview. " +
          "Write ![[name.figma]] in a note to show it there."
      ],
      [
        "File info",
        "The File info tab in the right sidebar shows the open file's size, dates, and resolution or length."
      ]
    ]);
  }
}
