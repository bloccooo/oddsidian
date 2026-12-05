import { settingsHowItWorks, settingsIntro, settingsSection, toggleSetting } from "@oddsidian/shared/obsidian";
import { type App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_CODE_EXTENSIONS, parseExtensionList } from "./code/languages";
import type OddFilesPlugin from "./main";

/** Shared with the team (data.json is committed to the vault). */
export interface OddFilesSettings {
  codeExtensions: string[];
  wrapLines: boolean;
}

export const DEFAULT_SETTINGS: OddFilesSettings = {
  codeExtensions: DEFAULT_CODE_EXTENSIONS,
  wrapLines: false
};

export class OddFilesSettingTab extends PluginSettingTab {
  override icon = "file-heart";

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
    settingsIntro(el, "Odd Files", "Lets you open and look at many more kinds of files right inside Obsidian.");

    settingsSection(el, "vault");
    new Setting(el)
      .setName("File types to open as code")
      .setDesc("File extensions, separated by spaces. Restart Obsidian after changing this.")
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
      "In code and text files. Also a button at the top of every code file.",
      s.wrapLines,
      async (v) => {
        s.wrapLines = v;
        await this.plugin.persistSettings();
        this.plugin.refreshCodeViews();
      }
    );

    settingsHowItWorks(el, [
      [
        "File info",
        "⌘I (Ctrl+I) or the File info tab in the right sidebar shows the open file's details. For pictures, " +
          "videos, audio and 3D models, the size or length also shows in the status bar (bottom right)."
      ],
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
        "New… at the top of the file list → Figma link, and paste the link: the file shows Figma's live preview. " +
          "Write ![[name.figma]] in a note to show it there."
      ]
    ]);
  }
}
