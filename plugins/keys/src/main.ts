import { Plugin } from "obsidian";
import { addEditorCommands } from "./editor-commands";
import { KeysSettingTab } from "./settings";

/**
 * Recommended keyboard shortcuts, applied only when you ask (settings tab), plus the few editing
 * commands Obsidian lacks for them. Sets no keys by itself.
 */
export default class KeysPlugin extends Plugin {
  override onload() {
    addEditorCommands(this);
    this.addSettingTab(new KeysSettingTab(this.app, this));
  }
}
