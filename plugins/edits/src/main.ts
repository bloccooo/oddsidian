import { type App, Plugin, PluginSettingTab, Setting } from "obsidian";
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
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<EditsSettings> | null) };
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
  constructor(
    app: App,
    private readonly plugin: EditsPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    const toggle = (name: string, desc: string, key: keyof EditsSettings) =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addToggle((t) =>
          t.setValue(s[key]).onChange(async (v) => {
            s[key] = v;
            await this.plugin.persistSettings();
          })
        );

    toggle(
      "Type / to insert a block",
      "At the start of a line or after a space: headings, lists, checkboxes, callouts, tables, Figma previews, galleries… Shared with the team.",
      "slashMenu"
    );
    toggle(
      "Type @ to link a file",
      "Start a word with @ and pick a file: it becomes a link to that file. Shared with the team.",
      "mentionPicker"
    );
    toggle(
      "Toolbar on selected text",
      "Select text in a note to bold it, colour it, make it a heading or a callout, add a footnote… Shared with the team.",
      "toolbar"
    );
    new Setting(containerEl)
      .setName("Colours in notes")
      .setDesc(
        "Coloured highlights are written ==red:words== and coloured text ==red-text:words==. " +
          "They show in colour in Obsidian; elsewhere you see the text as written."
      );
  }
}
