import { identityApi } from "@oddsidian/shared/identity";
import { openPluginSettings } from "@oddsidian/shared/obsidian";
import { type App, PluginSettingTab, Setting } from "obsidian";
import type PresencePlugin from "./main";
import { personStatuses } from "./model";

/** Saved in data.json, which is committed: the same for the whole team. */
export interface PresenceSettings {
  /** Minutes after the last key/click during which someone counts as active. */
  activeMinutes: number;
}

export const DEFAULT_SETTINGS: PresenceSettings = { activeMinutes: 5 };

const MANAGER_ID = "odd-manager";
const IDENTITY_ID = "odd-identity";

export class PresenceSettingTab extends PluginSettingTab {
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
    const { containerEl } = this;
    containerEl.empty();
    const { plugin } = this;

    new Setting(containerEl)
      .setName("How it works")
      .setDesc(
        "Your teammates' avatars show next to the pages they're looking at (in the file list and next to the " +
          "page title), with a small dot when they have changes not synced yet. If you open a page someone " +
          "else hasn't synced, a warning tells you, so you don't both edit it. A warning sign means two " +
          "computers have unsynced changes to the same page: one of you will have to redo their changes."
      );

    new Setting(containerEl).setName("Connection").setHeading();
    this.status = new Setting(containerEl).setName("Status");
    this.renderStatus();

    new Setting(containerEl).setName("Just for you").setHeading();
    new Setting(containerEl)
      .setName("Show me to teammates")
      .setDesc(
        "Off: teammates don't see which pages you're on or what you haven't synced (and don't get warnings " +
          "about your changes). You still see them."
      )
      .addToggle((t) => t.setValue(plugin.visible).onChange((v) => (plugin.visible = v)));
    new Setting(containerEl)
      .setName("See yourself")
      .setDesc(
        "Shows this computer like a teammate (avatars in the file list, next to the page title, in the " +
          "people button). Handy to try presence alone. Warnings still need another computer."
      )
      .addToggle((t) => t.setValue(plugin.seeYourself).onChange((v) => (plugin.seeYourself = v)));

    new Setting(containerEl).setName("Team").setHeading();
    new Setting(containerEl)
      .setName("Active for (minutes)")
      .setDesc(
        "After the last key press, click or scroll, a person counts as looking at their pages for this " +
          "long. Then their avatar goes away (unsynced changes stay shown). Shared with the team."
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

    new Setting(containerEl).setName("Who's here").setHeading();
    this.peopleEl = containerEl.createDiv();
    this.renderPeople();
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
        b.setButtonText("Open Odd Identity").onClick(() => openPluginSettings(plugin.app, IDENTITY_ID))
      );
    } else if (kind === "off") {
      row.addButton((b) =>
        b.setButtonText("Open Odd Manager settings").onClick(() => openPluginSettings(plugin.app, MANAGER_ID))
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
