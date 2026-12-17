import { type App, Platform, Plugin, PluginSettingTab, Setting } from "obsidian";
import {
  loadSettings,
  settingsFootnote,
  settingsHowItWorks,
  settingsIntro,
  settingsSection,
  toggleSetting
} from "@oddsidian/shared/obsidian";
import { ExplorerBadges } from "./badges/controller";
import { CopyPathItems } from "./copypath/controller";
import { NewFileMenu } from "./create/controller";
import { HiddenFiles } from "./hidden/controller";
import { DEFAULT_HIDDEN_PATTERNS, parsePatterns } from "./hidden/plan";
import { PageIcons } from "./icons/controller";
import { ClickToOpen } from "./open/controller";
import { TidyButtons } from "./tidy/controller";
import { PasteFiles } from "./paste/controller";
import { RibbonController, type RibbonHideSetting } from "./ribbon/controller";
import { ClickedRowKeys } from "./keys/controller";
import { ClickedRow } from "./keys/clicked";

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
    this.settings = await loadSettings<ExplorerSettings>(this, DEFAULT_SETTINGS);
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
    new CopyPathItems(this).load();
    this.applyBodyClasses();
    if (Platform.isDesktopApp) {
      this.hidden = new HiddenFiles(this);
      this.hidden.load();
      const clicked = new ClickedRow(this);
      clicked.load();
      const paste = new PasteFiles(this, clicked);
      paste.load();
      new ClickToOpen(this).load();
      new ClickedRowKeys(this, clicked, paste).load();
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
  override icon = "folder-tree";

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
      "Makes the file list and the left bar clearer and handier: hidden files, note icons, more kinds of files and file shortcuts."
    );
    const save = () => this.plugin.persistSettings();

    settingsSection(el, "vault");
    new Setting(el)
      .setName("Never show")
      .setDesc(
        "Files never shown, even with the eye button. One per line: a name hides it everywhere (.DS_Store, " +
          "*.tmp), a path hides that folder (Art/.cache)."
      )
      .addTextArea((t) => {
        t.setValue(settings.hiddenPatterns.join("\n")).onChange(async (v) => {
          settings.hiddenPatterns = parsePatterns(v);
          await save();
        });
        t.inputEl.rows = 6;
      });
    toggleSetting(
      el,
      "Quiet properties",
      "Properties are the fields (tags, dates, icon…) Obsidian can add at the top of a note. This shows them " +
        "small and faded until you hover them, and hides them entirely when the note's only property is its icon.",
      settings.minimalProperties,
      async (v) => {
        settings.minimalProperties = v;
        await save();
      }
    );
    const hideToggle = (key: RibbonHideSetting, name: string, desc: string) =>
      toggleSetting(el, name, desc, settings[key], async (v) => {
        settings[key] = v;
        await save();
      });
    hideToggle(
      "hideCanvasRibbon",
      "Hide “Create new canvas” in the left bar",
      "The New… button at the top of the file list makes canvases."
    );
    hideToggle(
      "hideSwitcherRibbon",
      "Hide “Open quick switcher” in the left bar",
      "⌘O / Ctrl+O does the same: type part of a note name to open it."
    );
    hideToggle("hideCommandPaletteRibbon", "Hide “Open command palette” in the left bar", "⌘P / Ctrl+P does the same.");

    const tidy = this.plugin.tidy;
    if (tidy) {
      settingsSection(el, "mine");
      toggleSetting(
        el,
        "Show the open file in the file list",
        "When you open a file, the file list opens its folders, scrolls to it and highlights it.",
        tidy.autoReveal,
        (v) => (tidy.autoReveal = v)
      );
    }

    settingsHowItWorks(el, [
      [
        "Hidden files",
        "Files and folders starting with a dot (.gitignore, .comments…) are hidden by Obsidian. The eye button " +
          "at the top of the file list shows them, just for you."
      ],
      ["Note icons", "Click Add icon above a note's title and pick an emoji. It shows in " + "the file list too."],
      [
        "A file list that shows more",
        "Icons, badges and highlights on files and folders show what's happening to them: not synced yet, " +
          "shared, a teammate on it, and more."
      ],
      [
        "A tidier left bar",
        "Buttons you don't need are hidden, and useful ones are added at the bottom, like your profile and " +
          "who's around."
      ],
      [
        "Handy file actions",
        "Double-click a picture, spreadsheet or other file to open it in its own app. Click a file and press " +
          "Enter to rename it, ⌘D (Ctrl+D) to duplicate it, or ⌘C (Ctrl+C) to copy it. Click a folder and press " +
          "⌘V (Ctrl+V) to paste copied files there, also files copied in Finder / Explorer. " +
          "The New… button at the top of the file list makes other kinds of files."
      ]
    ]);
    settingsFootnote(
      el,
      "Other Odd plugins (Odd Git Sync, Odd Share, Odd Presence, Odd Identity…) add their marks to the file " +
        "list and their buttons to the left bar through Odd Explorer."
    );
  }
}
