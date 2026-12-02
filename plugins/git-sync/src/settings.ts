import { identityApi } from "@oddsidian/shared/identity";
import { settingsHowItWorks, settingsIntro, toggleSetting } from "@oddsidian/shared/obsidian";
import { type App, PluginSettingTab, Setting } from "obsidian";
import type GitSyncPlugin from "./main";

export interface GitSyncSettings {
  authorName: string;
  authorEmail: string;
  /** Optional absolute path to the git binary when it isn't on PATH. */
  gitPath: string;
  /** Background fetch interval in minutes (0 = off). Only updates the "behind" count. */
  fetchIntervalMinutes: number;
  /** Ask before pushing files over 50 MB not stored with LFS, or over 500 MB. Shared with the team. */
  warnLargeFiles: boolean;
}

export const DEFAULT_SETTINGS: GitSyncSettings = {
  authorName: "",
  authorEmail: "",
  gitPath: "",
  fetchIntervalMinutes: 5,
  warnLargeFiles: true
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
  await plugin.saveData({ fetchIntervalMinutes: s.fetchIntervalMinutes, warnLargeFiles: s.warnLargeFiles });
}

export class GitSyncSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: GitSyncPlugin
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl: el } = this;
    el.empty();
    const s = this.plugin.settings;
    settingsIntro(
      el,
      "Odd Git Sync",
      "One Sync button gets your teammates' changes and sends yours, so everyone works on the same vault."
    );
    /** Text fields of the personal settings (local storage): only on this computer. */
    const text = (key: LocalKey, name: string, desc: string, placeholder = "") =>
      new Setting(el)
        .setName(name)
        .setDesc(`${desc} Only on this computer.`)
        .addText((t) =>
          t
            .setPlaceholder(placeholder)
            .setValue(s[key])
            .onChange(async (v) => {
              s[key] = v;
              await this.plugin.persistSettings();
            })
        );

    new Setting(el).setName("You").setHeading();
    const identity = identityApi(this.app);
    const me = identity?.me();
    if (identity && me?.email) {
      new Setting(el)
        .setName("Your profile")
        .setDesc(`Your changes are saved as ${me.name} <${me.email}>, from your Odd Identity profile.`)
        .addButton((b) => b.setButtonText("Edit profile").onClick(() => identity.openSettings()));
    } else {
      if (identity) {
        new Setting(el)
          .setName("Your profile")
          .setDesc(
            me
              ? "Add your email to your Odd Identity profile and your changes will be saved with it. Until then the fields below are used."
              : "Set up your Odd Identity profile and your changes will be saved with its name and email. Until then the fields below are used."
          )
          .addButton((b) =>
            b.setButtonText(me ? "Edit profile" : "Set up").onClick(() => {
              if (me) identity.openSettings();
              else void identity.setUp().then(() => this.display());
            })
          );
      }
      text("authorName", "Your name", "Shown in the history next to your changes.", "Ada");
      text("authorEmail", "Your email", "Saved with your changes.", "ada@example.com");
    }

    new Setting(el).setName("Syncing").setHeading();
    new Setting(el)
      .setName("Check for teammates' changes every (minutes)")
      .setDesc("Only updates the Sync button; never changes your files. 0 turns it off. Shared with the team.")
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
    toggleSetting(
      el,
      "Warn before sharing very big files",
      "Asks before pushing a file over 50 MB that isn't stored as a big file (Git LFS), or any file " +
        "over 500 MB. Shared with the team.",
      s.warnLargeFiles,
      async (v) => {
        s.warnLargeFiles = v;
        await this.plugin.persistSettings();
      }
    );
    text("gitPath", "Git program", "Where git is installed. Leave empty unless Sync says it can't find git.", "git");

    settingsHowItWorks(el, [
      [
        "Sync",
        "The Sync button in the left bar saves your changes, gets your teammates' and sends yours. Its number " +
          "is how many files aren't synced yet; a purple dot means teammates have changes for you."
      ],
      [
        "The page you're on",
        "The status bar (bottom right) says if it's ✓ Synced, ● Not synced, ↑ Not pushed yet or ↓ has teammate " +
          "changes to get. Unsynced files are coloured in the file list."
      ],
      ["Send only one page", "Right-click it (or its tab's ⋯ menu) → Push only this file."],
      [
        "The sync panel",
        "Click the status bar: every changed file, with Push and Discard for each, and a Vault settings section " +
          "for Obsidian's hidden settings files."
      ],
      [
        "When changes clash",
        "If you and a teammate changed the same thing, nothing is touched: a Resolve conflicts tab opens. For " +
          "each file keep yours, theirs or both, or combine them line by line, then Finish sync."
      ],
      [
        "Very big files",
        "Before sending a very big file, Sync asks first: big files belong in Git LFS, huge ones probably " +
          "don't belong in the vault."
      ]
    ]);
  }
}
