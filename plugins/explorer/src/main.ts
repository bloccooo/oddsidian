import { type App, Platform, Plugin, PluginSettingTab, Setting } from "obsidian";
import { settingsHowItWorks, settingsIntro, toggleSetting } from "@oddsidian/shared/obsidian";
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
    const { containerEl: el } = this;
    const { settings } = this.plugin;
    el.empty();
    settingsIntro(
      el,
      "Odd Explorer",
      "Extras for the file list: show hidden files, make more kinds of files, paste files, add page icons, " +
        "and a tidy left bar."
    );
    const save = () => this.plugin.persistSettings();

    new Setting(el).setName("File list").setHeading();
    new Setting(el)
      .setName("Never show")
      .setDesc(
        "Files never shown, even with the eye button. One per line: a name hides it everywhere (.DS_Store, " +
          "*.tmp), a path hides that folder (Art/.cache). Shared with the team."
      )
      .addTextArea((t) => {
        t.setValue(settings.hiddenPatterns.join("\n")).onChange(async (v) => {
          settings.hiddenPatterns = parsePatterns(v);
          await save();
        });
        t.inputEl.rows = 6;
      });
    const tidy = this.plugin.tidy;
    if (tidy) {
      toggleSetting(
        el,
        "Show the open file in the file list",
        "When you open a file, the file list opens its folders, scrolls to it and highlights it. " +
          "Only on this computer.",
        tidy.autoReveal,
        (v) => (tidy.autoReveal = v)
      );
    }

    new Setting(el).setName("Left bar").setHeading();
    const hideToggle = (key: RibbonHideSetting, name: string, desc: string) =>
      toggleSetting(el, name, `${desc} Shared with the team.`, settings[key], async (v) => {
        settings[key] = v;
        await save();
      });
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

    new Setting(el).setName("Pages").setHeading();
    toggleSetting(
      el,
      "Quiet properties",
      "Shows the properties at the top of a page small and faded until you hover them, and hides the " +
        "block entirely when the page only has an icon. Shared with the team.",
      settings.minimalProperties,
      async (v) => {
        settings.minimalProperties = v;
        await save();
      }
    );

    settingsHowItWorks(el, [
      [
        "Open a file",
        "A single click opens the file inside Obsidian. Double-click a picture, video, spreadsheet or other " +
          "file to open it in its own app (Photoshop, Excel…)."
      ],
      ["Rename a file", "Click a file or folder, then press Enter."],
      [
        "Hidden files",
        "Files and folders starting with a dot (.gitignore, .comments…) are hidden by Obsidian. The eye button " +
          "at the top of the file list shows them, just for you."
      ],
      [
        "New files",
        "The page-with-a-plus button at the top of the file list makes other kinds of files: a canvas, a table, " +
          "a Figma link, or a text or code file. New files, notes and folders (also ⌘N) go next to the file or " +
          "folder you last clicked or opened."
      ],
      [
        "Paste files",
        "Copy files or folders in Finder / Explorer, click a folder in the file list, then press ⌘V (Ctrl+V). " +
          "Or right-click a folder → Paste files here. A copied picture is saved as a PNG."
      ],
      [
        "Page icons",
        "Click Add icon above a page title (or right-click a page → Add icon) and pick an emoji. It shows in " +
          "the file list too."
      ],
      [
        "Marks from the other Odd plugins",
        "The file list shows what the other Odd plugins know: files not synced yet (Odd Git Sync), shared " +
          "files (Odd Share), teammates on a page (Odd Presence)."
      ],
      [
        "Left bar",
        "The bar of icons on the far left is tidied, and the buttons of the other Odd plugins sit at its " +
          "bottom (your profile and who's around, from Odd Identity)."
      ]
    ]);
  }
}
