import { identityApi } from "@oddsidian/shared/identity";
import { openPluginSettings, settingsHowItWorks, settingsIntro, toggleSetting } from "@oddsidian/shared/obsidian";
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
    const { containerEl: el } = this;
    el.empty();
    const { plugin } = this;
    settingsIntro(
      el,
      "Odd Presence",
      "See which pages your teammates have open and which they haven't synced, and get a warning before you " +
        "both edit the same page."
    );

    new Setting(el).setName("Connection").setHeading();
    this.status = new Setting(el).setName("Status");
    this.renderStatus();

    new Setting(el).setName("You").setHeading();
    toggleSetting(
      el,
      "Show me to teammates",
      "Off: teammates don't see which pages you're on or what you haven't synced (and don't get warnings " +
        "about your changes). You still see them. Only on this computer.",
      plugin.visible,
      (v) => (plugin.visible = v)
    );
    toggleSetting(
      el,
      "See yourself",
      "Shows this computer like a teammate, handy to try presence alone. Warnings still need another " +
        "computer. Only on this computer.",
      plugin.seeYourself,
      (v) => (plugin.seeYourself = v)
    );

    new Setting(el).setName("Who's here").setHeading();
    new Setting(el)
      .setName("Active for (minutes)")
      .setDesc(
        "After their last key press, click or scroll, a person counts as looking at their pages for this " +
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
    this.peopleEl = el.createDiv();
    this.renderPeople();

    settingsHowItWorks(el, [
      [
        "Who's on a page",
        "Teammates' avatars show next to the pages they're looking at, in the file list and next to the page " +
          "title. Collapsed folders show who's inside. The people button at the bottom of the left bar lists everyone."
      ],
      [
        "Changes not synced yet",
        "A small dot on an avatar means that teammate changed the page and hasn't synced yet. A faded avatar: " +
          "their computer is off, but the changes are still waiting there."
      ],
      [
        "Warning before you edit",
        "Open a page someone else hasn't synced and a banner tells you, so you don't both change it. " +
          "Got it hides the banner."
      ],
      [
        "Warning sign",
        "Two computers (yours included) have unsynced changes to the same page. The second one to sync will " +
          "have to choose which changes to keep, so talk to each other first."
      ],
      [
        "What teammates see about you",
        "The pages on your screen, whether you're active, and which files you haven't synced. Never what's in them."
      ],
      ["Needs", "Odd Manager's relay, and your Odd Identity profile. Odd Git Sync for the unsynced changes."]
    ]);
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
