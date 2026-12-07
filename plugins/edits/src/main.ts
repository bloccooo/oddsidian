import {
  loadSettings,
  settingsHowItWorks,
  settingsIntro,
  settingsSection,
  toggleSetting
} from "@oddsidian/shared/obsidian";
import { type App, Plugin, PluginSettingTab } from "obsidian";
import { calloutEditorExtension, calloutPostProcessor } from "./callout-ui";
import { colorEditorExtension, colorPostProcessor } from "./color-render";
import { MentionSuggest, SlashSuggest } from "./suggest";
import { toolbarExtension } from "./toolbar";

/** Shared with the team (data.json is committed). */
export interface EditsSettings {
  slashMenu: boolean;
  mentionPicker: boolean;
  toolbar: boolean;
}

const DEFAULT_SETTINGS: EditsSettings = {
  slashMenu: true,
  mentionPicker: true,
  toolbar: true
};

export default class EditsPlugin extends Plugin {
  override settings: EditsSettings = DEFAULT_SETTINGS;

  override async onload() {
    this.settings = await loadSettings<EditsSettings>(this, DEFAULT_SETTINGS);
    this.addSettingTab(new EditsSettingTab(this.app, this));
    this.registerEditorSuggest(new SlashSuggest(this));
    this.registerEditorSuggest(new MentionSuggest(this));
    this.registerEditorExtension([colorEditorExtension, toolbarExtension(this), calloutEditorExtension(this.app)]);
    this.registerMarkdownPostProcessor(colorPostProcessor);
    this.registerMarkdownPostProcessor(calloutPostProcessor(this.app));
  }

  async persistSettings() {
    await this.saveData(this.settings);
  }
}

class EditsSettingTab extends PluginSettingTab {
  override icon = "pencil-line";

  constructor(
    app: App,
    private readonly plugin: EditsPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl: el } = this;
    const s = this.plugin.settings;
    el.empty();
    settingsIntro(
      el,
      "Odd Edits",
      "Makes writing notes easier, with quick ways to insert blocks, link files and format text."
    );

    settingsSection(el, "vault");
    const toggle = (name: string, desc: string, key: keyof EditsSettings) =>
      toggleSetting(el, name, desc, s[key], async (v) => {
        s[key] = v;
        await this.plugin.persistSettings();
      });
    toggle("Type / to insert a block", "Opens a menu of headings, lists, callouts, tables…", "slashMenu");
    toggle("Type @ to link a file", "Opens a list of files to link to.", "mentionPicker");
    toggle("Toolbar on selected text", "Shows formatting buttons above the text you select.", "toolbar");

    settingsHowItWorks(el, [
      [
        "Insert a block",
        "Type / at the start of a line or after a space, then pick: headings, lists, checkboxes, callouts, " +
          "tables, Figma previews, galleries, sketches…"
      ],
      ["Link a file", "Start a word with @ and pick a file: it becomes a link to that file."],
      [
        "Format selected text",
        "Select text in a note for a toolbar: bold, italic, headings, highlight and text colours, footnotes, callouts…"
      ],
      [
        "Colours in notes",
        "Coloured highlights are written ==red:words== and coloured text ==red-text:words==. They show in " +
          "colour in Obsidian; elsewhere you see the text as written."
      ]
    ]);
  }
}
