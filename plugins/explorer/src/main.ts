import { type App, Platform, Plugin, PluginSettingTab, Setting } from "obsidian";
import { HiddenFiles } from "./hidden/controller";
import { DEFAULT_HIDDEN_PATTERNS, parsePatterns } from "./hidden/plan";
import { PageIcons } from "./icons/controller";
import { PasteFiles } from "./paste/controller";

/** Shared with the team (data.json is committed). Whether hidden files are shown is personal. */
interface ExplorerSettings {
  /** Never shown even when hidden files are on (names or paths, `*` allowed). */
  hiddenPatterns: string[];
}

const DEFAULT_SETTINGS: ExplorerSettings = { hiddenPatterns: DEFAULT_HIDDEN_PATTERNS };

export default class ExplorerPlugin extends Plugin {
  override settings: ExplorerSettings = DEFAULT_SETTINGS;
  private hidden: HiddenFiles | null = null;
  private icons: PageIcons | null = null;

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ExplorerSettings> | null) };
    this.addSettingTab(new ExplorerSettingTab(this.app, this));

    this.icons = new PageIcons(this);
    this.icons.load();
    if (Platform.isDesktopApp) {
      this.hidden = new HiddenFiles(this);
      this.hidden.load();
      new PasteFiles(this).load();
    }
  }

  override onunload() {
    this.hidden?.unload();
    this.icons?.unload();
  }

  async persistSettings() {
    await this.saveData(this.settings);
    this.hidden?.rescanSoon();
  }
}

class ExplorerSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: ExplorerPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl } = this;
    containerEl.empty();
    new Setting(containerEl).setName("Hidden files").setHeading();
    containerEl.createDiv({
      cls: "setting-item-description",
      text:
        "Files and folders starting with a dot (.gitignore, .comments…) are hidden by Obsidian. The eye button " +
        "at the top of the file list shows them (just for you)."
    });
    new Setting(containerEl)
      .setName("Never show")
      .setDesc(
        "One per line. A name hides it everywhere (.DS_Store, *.tmp); a path hides that folder (Art/.cache). " +
          ".git and the .obsidian settings folder are never shown. Shared with the team."
      )
      .addTextArea((t) => {
        t.setValue(this.plugin.settings.hiddenPatterns.join("\n")).onChange(async (v) => {
          this.plugin.settings.hiddenPatterns = parsePatterns(v);
          await this.plugin.persistSettings();
        });
        t.inputEl.rows = 6;
      });

    new Setting(containerEl).setName("Pasting files").setHeading();
    containerEl.createDiv({
      cls: "setting-item-description",
      text:
        "Copy files or folders in Finder / Explorer, click a folder in the file list, then press ⌘V (Ctrl+V). " +
        "Or right-click a folder → Paste files here. A copied picture is saved as a PNG."
    });

    new Setting(containerEl).setName("Page icons").setHeading();
    containerEl.createDiv({
      cls: "setting-item-description",
      text:
        "Click “Add icon” above a page title (or right-click a page → Add icon). The emoji is saved in the " +
        "page's icon property and shown in the file list."
    });
  }
}
