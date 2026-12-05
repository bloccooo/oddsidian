import { MANAGER_PLUGIN_ID } from "@oddsidian/shared";
import { IDENTITY_PLUGIN_ID, identityApi } from "@oddsidian/shared/identity";
import {
  openPluginSettings,
  settingsFootnote,
  settingsHowItWorks,
  settingsIntro,
  settingsSection,
  toggleSetting
} from "@oddsidian/shared/obsidian";
import { type App, PluginSettingTab, Setting } from "obsidian";
import type PresencePlugin from "./main";
import { personStatuses } from "./model";

/** Saved in data.json, which is committed: the same for the whole team. */
export interface PresenceSettings {
  /** Minutes after the last key/click during which someone counts as active. */
  activeMinutes: number;
}

export const DEFAULT_SETTINGS: PresenceSettings = { activeMinutes: 5 };

export class PresenceSettingTab extends PluginSettingTab {
  override icon = "activity";

  private status: Setting | null = null;
  private peopleEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly plugin: PresencePlugin
  ) {
    super(app, plugin);
  }

  /** Live parts only (connection, who's here), so typing in a field isn't interrupted. */
  redrawLive() {
    if (!this.containerEl.isShown()) return;
    this.renderStatus();
    this.renderPeople();
  }

  override display(): void {
    const { containerEl: el } = this;
    el.empty();
    const { plugin } = this;
    settingsIntro(
      el,
      "Odd Presence",
      "Lets you see where your teammates are in the vault, so you don't edit the same note at the same time."
    );

    new Setting(el).setName("Connection").setHeading();
    this.status = new Setting(el).setName("Status");
    this.renderStatus();

    new Setting(el).setName("Who's here").setHeading();
    this.peopleEl = el.createDiv();
    this.renderPeople();

    settingsSection(el, "vault");
    new Setting(el)
      .setName("Active for (minutes)")
      .setDesc(
        "After their last key press, click or scroll, a person counts as looking at their notes for this " +
          "long. Then their avatar goes away (unsynced changes stay shown)."
      )
      .addText((t) => {
        t.inputEl.type = "number";
        t.inputEl.min = "1";
        t.inputEl.max = "120";
        t.setValue(String(plugin.settings.activeMinutes)).onChange(async (v) => {
          const n = Math.round(Number(v));
          if (!Number.isFinite(n) || n < 1 || n > 120) return;
          plugin.settings.activeMinutes = n;
          await plugin.saveSettings();
        });
      });

    settingsSection(el, "mine");
    toggleSetting(
      el,
      "Show me to teammates",
      "Off: teammates don't see which notes you're on or what you haven't synced (and don't get warnings " +
        "about your changes). You still see them.",
      plugin.visible,
      (v) => (plugin.visible = v)
    );
    toggleSetting(
      el,
      "See yourself",
      "Shows this computer like a teammate, handy to try presence alone. Warnings still need another computer.",
      plugin.seeYourself,
      (v) => (plugin.seeYourself = v)
    );

    settingsHowItWorks(el, [
      [
        "Teammates in the file list",
        "Avatars show where teammates are looking or editing, in the file list and next to the note's title. " +
          "A dot on an avatar: changes they haven't synced yet."
      ],
      [
        "Warnings",
        "When a teammate has unsynced changes to a note, a banner on it and a warning sign in the file list " +
          "tell you, so you can talk before you both change it."
      ]
    ]);
    settingsFootnote(
      el,
      "Needs Odd Manager's relay and your Odd Identity profile. Unsynced changes come from Odd Git Sync."
    );
  }

  private renderStatus() {
    const row = this.status;
    if (!row) return;
    const { plugin } = this;
    const kind = plugin.connection.status.kind;
    row.setDesc(plugin.statusLine());
    row.descEl.toggleClass("mod-warning", kind === "waiting");
    row.controlEl.empty();
    const identity = identityApi(plugin.app);
    if (kind === "off" && identity && !identity.me()) {
      row.addButton((b) => b.setButtonText("Set up my profile").onClick(() => void identity.setUp()));
    } else if (kind === "off" && !identity) {
      row.addButton((b) =>
        b.setButtonText("Open Odd Identity").onClick(() => openPluginSettings(plugin.app, IDENTITY_PLUGIN_ID))
      );
    } else if (kind === "off") {
      row.addButton((b) =>
        b.setButtonText("Open Odd Manager settings").onClick(() => openPluginSettings(plugin.app, MANAGER_PLUGIN_ID))
      );
    } else {
      row.addButton((b) => b.setButtonText("Reconnect").onClick(() => plugin.connection.restart()));
    }
  }

  private renderPeople() {
    const el = this.peopleEl;
    if (!el) return;
    el.empty();
    const { plugin } = this;
    const people = personStatuses(plugin.summary?.people ?? []);
    if (!people.length) {
      new Setting(el).setDesc(
        plugin.connection.status.kind === "connected" ? "Nobody else right now." : "Not connected."
      );
      return;
    }
    const word = { active: "Here", idle: "Away", offline: "Offline" } as const;
    for (const p of people) {
      const who = plugin.who(p.person);
      const row = new Setting(el)
        .setName(p.self ? `${who.name} (you)` : who.name)
        .setDesc([word[p.status], p.detail].filter(Boolean).join(" · "));
      if (p.file) {
        const file = p.file;
        row.addButton((b) =>
          b.setButtonText("Open").onClick(() => void plugin.app.workspace.openLinkText(file, "", false))
        );
      }
    }
  }
}
