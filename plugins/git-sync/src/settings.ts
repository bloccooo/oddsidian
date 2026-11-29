import { type App, PluginSettingTab, Setting } from "obsidian";
import type GitSyncPlugin from "./main";

export interface GitSyncSettings {
  authorName: string;
  authorEmail: string;
  /** Optional absolute path to the git binary when it isn't on PATH. */
  gitPath: string;
  /** Background fetch interval in minutes (0 = off). Only updates the "behind" count. */
  fetchIntervalMinutes: number;
}

export const DEFAULT_SETTINGS: GitSyncSettings = {
  authorName: "",
  authorEmail: "",
  gitPath: "",
  fetchIntervalMinutes: 5
};

// Identity is personal: kept in this device's local storage, NOT in data.json
// (data.json can be committed to the vault and shared with the team).
const LOCAL_KEYS = ["authorName", "authorEmail", "gitPath"] as const;
type LocalKey = (typeof LOCAL_KEYS)[number];

export async function loadSettings(plugin: GitSyncPlugin): Promise<GitSyncSettings> {
  const shared = (await plugin.loadData()) as Partial<GitSyncSettings> | null;
  const settings: GitSyncSettings = { ...DEFAULT_SETTINGS, ...shared };
  for (const key of LOCAL_KEYS) {
    const v = plugin.app.loadLocalStorage(`odd-git-sync:${key}`) as unknown;
    if (typeof v === "string") settings[key] = v;
  }
  return settings;
}

export async function saveSettings(plugin: GitSyncPlugin, s: GitSyncSettings): Promise<void> {
  for (const key of LOCAL_KEYS) plugin.app.saveLocalStorage(`odd-git-sync:${key}`, s[key]);
  await plugin.saveData({ fetchIntervalMinutes: s.fetchIntervalMinutes });
}

export class GitSyncSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: GitSyncPlugin
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    const s = this.plugin.settings;
    const text = (key: LocalKey, name: string, desc: string, placeholder = "") =>
      new Setting(containerEl)
        .setName(name)
        .setDesc(desc)
        .addText((t) =>
          t
            .setPlaceholder(placeholder)
            .setValue(s[key])
            .onChange(async (v) => {
              s[key] = v;
              await this.plugin.persistSettings();
            })
        );

    text("authorName", "Your name", "Shown in the history next to your changes. Stored on this device only.", "Ada");
    text("authorEmail", "Your email", "Stored on this device only.", "ada@example.com");
    text("gitPath", "Git executable", "Leave empty unless git isn't found automatically.", "git");
    new Setting(containerEl)
      .setName("Check for teammates' changes every (minutes)")
      .setDesc("Only updates the counter; never changes your files. 0 turns it off.")
      .addText((t) =>
        t.setValue(String(s.fetchIntervalMinutes)).onChange(async (v) => {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 0) {
            s.fetchIntervalMinutes = n;
            await this.plugin.persistSettings();
            this.plugin.restartFetchTimer();
          }
        })
      );
  }
}
