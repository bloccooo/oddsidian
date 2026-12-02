// Personal settings, kept on this device (local storage): a plugin's data.json is committed and
// shared with the whole team, and these are each person's own choices.
import { loadLocal } from "@oddsidian/shared/obsidian";
import { type App, PluginSettingTab, Setting } from "obsidian";
import { MIN_VERSION } from "./claude/find";
import type AgentPlugin from "./main";

export interface AgentSettings {
  /** Commands the user clicked "Always allow" on. */
  alwaysAllow: string[];
  /** Where Claude Code is, when it isn't found by itself ("" = look for it). */
  claudePath: string;
}

const DEFAULTS: AgentSettings = { alwaysAllow: [], claudePath: "" };
const KEY = "odd-agent:settings";

export function loadSettings(app: App): AgentSettings {
  const raw = loadLocal<Partial<AgentSettings>>(app, KEY, {});
  const s = { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!Array.isArray(s.alwaysAllow)) s.alwaysAllow = [];
  s.alwaysAllow = s.alwaysAllow.filter((c): c is string => typeof c === "string");
  if (typeof s.claudePath !== "string") s.claudePath = "";
  return s;
}

export function saveSettings(app: App, change: Partial<AgentSettings>): AgentSettings {
  const s = { ...loadSettings(app), ...change };
  app.saveLocalStorage(KEY, s);
  return s;
}

export class AgentSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: AgentPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl } = this;
    containerEl.empty();
    const s = loadSettings(this.app);

    new Setting(containerEl)
      .setName("Only on this computer")
      .setDesc("These settings are yours: they aren't shared with the team.");

    const status = this.plugin.status;
    const statusText =
      status.kind === "ready"
        ? `Found Claude Code ${status.version} (${status.path}).`
        : status.kind === "logged-out"
          ? `Found Claude Code ${status.version}, but nobody is logged in.`
          : status.kind === "old"
            ? `Found Claude Code ${status.version}: it needs ${MIN_VERSION} or newer.`
            : status.kind === "missing"
              ? "Claude Code wasn't found on this computer."
              : "Looking for Claude Code…";
    new Setting(containerEl)
      .setName("Claude Code")
      .setDesc(statusText)
      .addButton((b) =>
        b.setButtonText("Check again").onClick(async () => {
          b.setDisabled(true).setButtonText("Checking…");
          await this.plugin.checkSetup();
          this.display();
        })
      );

    new Setting(containerEl)
      .setName("Where Claude Code is")
      .setDesc("Leave empty to find it by itself. Only needed if it's installed somewhere unusual.")
      .addText((t) =>
        t
          .setPlaceholder("/Users/me/.local/bin/claude")
          .setValue(s.claudePath)
          .onChange((v) => saveSettings(this.app, { claudePath: v.trim() }))
      );

    new Setting(containerEl).setName("Commands you always allow").setHeading();
    if (s.alwaysAllow.length === 0) {
      new Setting(containerEl)
        .setName("None yet")
        .setDesc("When Claude asks to run a command, “Always allow” adds it here. It then runs without asking.");
    }
    for (const command of s.alwaysAllow) {
      new Setting(containerEl)
        .setName(createFragment((f) => f.createEl("code", { text: command })))
        .addExtraButton((b) =>
          b
            .setIcon("x")
            .setTooltip("Ask again next time")
            .onClick(() => {
              saveSettings(this.app, { alwaysAllow: loadSettings(this.app).alwaysAllow.filter((c) => c !== command) });
              this.display();
            })
        );
    }

    new Setting(containerEl).setName("How it works").setHeading();
    new Setting(containerEl)
      .setName("Your own Claude account")
      .setDesc(
        "The chat uses Claude Code installed on this computer, logged in with your own account. " +
          "Nothing about it is stored in the vault."
      );
    new Setting(containerEl)
      .setName("What Claude may do")
      .setDesc(
        "It reads, searches and changes files in the vault without asking (use the Sync panel to see or undo " +
          "changes). It asks before running any command. It can look at git history, but never syncs: that's " +
          "always your Sync button."
      );
  }
}
