import { type App, Platform, Plugin, PluginSettingTab, Setting } from "obsidian";
import { ExplorerBadges } from "./badges/controller";
import { NewFileMenu } from "./create/controller";
import { HiddenFiles } from "./hidden/controller";
import { DEFAULT_HIDDEN_PATTERNS, parsePatterns } from "./hidden/plan";
import { PageIcons } from "./icons/controller";
import { ClickToOpen } from "./open/controller";
import { TidyButtons } from "./tidy/controller";
import { PasteFiles } from "./paste/controller";
import { RibbonController, type RibbonHideSetting } from "./ribbon/controller";
import { EnterToRename } from "./rename/controller";

/** Shared with the team (data.json is committed). Whether hidden files are shown is personal. */
interface ExplorerSettings {
  /** Never shown even when hidden files are on (names or paths, `*` allowed). */
  hiddenPatterns: string[];
  /** Smaller, quieter properties block at the top of pages. */
  minimalProperties: boolean;
  /** Hide the Canvas plugin's icon in the left bar (the New… menu makes canvases). */
  hideCanvasRibbon: boolean;
  /** Hide Obsidian's quick switcher icon in the left bar (⌘O does the same). */
  hideSwitcherRibbon: boolean;
  /** Hide Obsidian's command palette icon in the left bar (⌘P does the same). */
  hideCommandPaletteRibbon: boolean;
}

const DEFAULT_SETTINGS: ExplorerSettings = {
  hiddenPatterns: DEFAULT_HIDDEN_PATTERNS,
  minimalProperties: true,
  hideCanvasRibbon: true,
  hideSwitcherRibbon: true,
  hideCommandPaletteRibbon: true
};

export default class ExplorerPlugin extends Plugin {
  override settings: ExplorerSettings = DEFAULT_SETTINGS;
  private hidden: HiddenFiles | null = null;
  private icons: PageIcons | null = null;
  private newFiles: NewFileMenu | null = null;
  private badges: ExplorerBadges | null = null;
  private ribbon: RibbonController | null = null;
  tidy: TidyButtons | null = null;

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ExplorerSettings> | null) };
    this.addSettingTab(new ExplorerSettingTab(this.app, this));

    this.icons = new PageIcons(this);
    this.icons.load();
    this.badges = new ExplorerBadges(this);
    this.badges.load();
    this.ribbon = new RibbonController(this);
    this.ribbon.load();
    this.newFiles = new NewFileMenu(this);
    this.newFiles.load();
    this.tidy = new TidyButtons(this);
    this.tidy.load();
    this.applyBodyClasses();
    if (Platform.isDesktopApp) {
      this.hidden = new HiddenFiles(this);
      this.hidden.load();
      new PasteFiles(this).load();
      new ClickToOpen(this).load();
      new EnterToRename(this).load();
    }
  }

  override onunload() {
    this.hidden?.unload();
    this.icons?.unload();
    this.badges?.unload();
    this.ribbon?.unload();
    this.newFiles?.unload();
    this.tidy?.unload();
    document.body.removeClass("odd-minimal-properties");
  }

  /** Public: another Odd plugin's file list badges changed (see shared/explorer-badges). */
  oddExplorerBadgesChanged() {
    this.badges?.collectSoon();
  }

  /** Public: another Odd plugin's left bar buttons changed (see shared/ribbon). */
  oddRibbonChanged() {
    this.ribbon?.collectSoon();
  }

  /** Public: whether Odd Explorer draws the other plugins' left bar buttons (see shared/ribbon). */
  oddRibbonHost(): boolean {
    return this.ribbon?.hosting ?? false;
  }

  async persistSettings() {
    await this.saveData(this.settings);
    this.applyBodyClasses();
    this.hidden?.rescanSoon();
    this.tidy?.apply();
    this.ribbon?.apply();
  }

  private applyBodyClasses() {
    document.body.toggleClass("odd-minimal-properties", this.settings.minimalProperties);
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
    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "Files and folders starting with a dot (.gitignore, .comments…) are hidden by Obsidian. The eye button " +
          "at the top of the file list shows them (just for you)."
      );
    new Setting(containerEl)
      .setName("Never show")
      .setDesc(
        "One per line. A name hides it everywhere (.DS_Store, *.tmp); a path hides that folder (Art/.cache). " +
          "Shared with the team."
      )
      .addTextArea((t) => {
        t.setValue(this.plugin.settings.hiddenPatterns.join("\n")).onChange(async (v) => {
          this.plugin.settings.hiddenPatterns = parsePatterns(v);
          await this.plugin.persistSettings();
        });
        t.inputEl.rows = 6;
      });

    new Setting(containerEl).setName("New files").setHeading();
    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "The page-with-a-plus button at the top of the file list (next to New note and New folder) makes " +
          "other kinds of files: a canvas, a Figma link, or a text or code file with the extension you choose. " +
          "New files, and New note / New folder (buttons and ⌘N), go next to the file or folder you last clicked or opened."
      );

    new Setting(containerEl).setName("Left bar").setHeading();
    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "Odd Explorer tidies the bar of icons on the far left, and places the buttons of the other Odd " +
          "plugins at its bottom (your profile and who's around, from Odd Identity). These choices are shared with the team."
      );
    const hideToggle = (key: RibbonHideSetting, name: string, desc: string) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addToggle((t) =>
          t.setValue(this.plugin.settings[key]).onChange(async (v) => {
            this.plugin.settings[key] = v;
            await this.plugin.persistSettings();
          })
        );
    hideToggle(
      "hideCanvasRibbon",
      "Hide “Create new canvas”",
      "The New… button at the top of the file list makes canvases."
    );
    hideToggle(
      "hideSwitcherRibbon",
      "Hide “Open quick switcher”",
      "⌘O / Ctrl+O does the same: type part of a page name to open it."
    );
    hideToggle("hideCommandPaletteRibbon", "Hide “Open command palette”", "⌘P / Ctrl+P does the same.");
    new Setting(containerEl).setName("Opening files").setHeading();
    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "In the file list, a single click always opens the file inside Obsidian. Double-click a picture, " +
          "video, spreadsheet or other file to open it in its own app (Photoshop, Excel…). Click a file " +
          "or folder then press Enter to rename it."
      );
    const tidy = this.plugin.tidy;
    if (tidy) {
      new Setting(containerEl)
        .setName("Show the open file in the file list")
        .setDesc(
          "When you open a file, the file list opens its folders, scrolls to it and highlights it. " + "Just for you."
        )
        .addToggle((t) => t.setValue(tidy.autoReveal).onChange((v) => (tidy.autoReveal = v)));
    }

    new Setting(containerEl).setName("Pasting files").setHeading();
    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "Copy files or folders in Finder / Explorer, click a folder in the file list, then press ⌘V (Ctrl+V). " +
          "Or right-click a folder → Paste files here. A copied picture is saved as a PNG (Odd Images then makes pictures smaller WebP files)."
      );

    new Setting(containerEl).setName("Page icons").setHeading();
    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "Click “Add icon” above a page title (or right-click a page → Add icon). The emoji is saved in the " +
          "page's icon property and shown in the file list."
      );

    new Setting(containerEl).setName("Properties").setHeading();
    new Setting(containerEl)
      .setName("Quiet properties")
      .setDesc(
        "Shows the properties at the top of a page small and faded until you hover them, and hides the " +
          "block entirely when the page only has an icon. Shared with the team."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.minimalProperties).onChange(async (v) => {
          this.plugin.settings.minimalProperties = v;
          await this.plugin.persistSettings();
        })
      );
  }
}
