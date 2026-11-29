import { MANAGER_PLUGIN_ID, TESTED_OBSIDIAN_VERSION, compareVersions } from "@oddsidian/shared";
import { type App, Notice, PluginSettingTab, Setting, apiVersion } from "obsidian";
import type ManagerPlugin from "./main";

/** Saved in data.json, which is committed: shared by the whole team. No secrets here. */
export interface ManagerSettings {
  relayUrl: string;
}

export const DEFAULT_SETTINGS: ManagerSettings = {
  relayUrl: ""
};

export class ManagerSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: ManagerPlugin
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    const same = compareVersions(apiVersion, TESTED_OBSIDIAN_VERSION) === 0;
    const version = new Setting(containerEl)
      .setName(`Tested with Obsidian ${TESTED_OBSIDIAN_VERSION}`)
      .setDesc(
        `The Odd plugins are tested and pinned to Obsidian ${TESTED_OBSIDIAN_VERSION}. Keep that version and ` +
          `turn off automatic updates (Settings → General) so everything keeps working. ` +
          (same ? "You're on it. ✓" : `You have ${apiVersion}: some things may not work as expected.`)
      );
    if (!same) version.descEl.addClass("mod-warning");

    new Setting(containerEl)
      .setName("Relay URL")
      .setDesc("Shared with the team (saved in the vault).")
      .addText((t) =>
        t
          .setPlaceholder("https://oddsidian.blocco.studio")
          .setValue(this.plugin.settings.relayUrl)
          .onChange(async (v) => {
            this.plugin.settings.relayUrl = v.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Team token")
      .setDesc("Personal to this device; never saved in the vault. Ask a teammate for it.")
      .addText((t) => {
        t.inputEl.type = "password";
        t.setValue(this.plugin.token).onChange((v) => this.plugin.saveToken(v));
      });

    new Setting(containerEl)
      .setName("Team plugins")
      .setDesc("Pinned versions live in .obsidian/team-plugins.json. Push it after changes so teammates get them.")
      .addButton((b) => b.setButtonText("Refresh").onClick(() => void this.loadTable(tableEl)))
      .addButton((b) =>
        b
          .setButtonText("Install now")
          .setTooltip("Install the pinned versions on this computer (doesn't change the lock file)")
          .onClick(async () => {
            await this.plugin.installFromLockfile(true);
            await this.loadTable(tableEl);
          })
      )
      .addButton((b) =>
        b
          .setButtonText("Update all")
          .setTooltip("Pin every team plugin to its latest version, then install")
          .setCta()
          .onClick(async () => {
            await this.plugin.updateAll();
            await this.loadTable(tableEl);
          })
      );

    const tableEl = containerEl.createDiv();
    void this.loadTable(tableEl);
  }

  private async loadTable(el: HTMLElement) {
    el.empty();
    new Setting(el).setName("Team plugins").setDesc("Loading…");
    let registryError = "";
    try {
      await this.plugin.fetchRegistry();
    } catch (e) {
      registryError = e instanceof Error ? e.message : String(e);
    }
    const rows = await this.plugin.status();
    el.empty();
    if (registryError) {
      const row = new Setting(el).setName("Couldn't reach the relay").setDesc(registryError);
      row.descEl.addClass("mod-warning");
    }

    const self = this.plugin.registry?.plugins[MANAGER_PLUGIN_ID]?.latest;
    if (self && compareVersions(self, this.plugin.manifest.version) > 0) {
      new Setting(el)
        .setName(`Odd Manager ${self} is available`)
        .setDesc(
          `You have ${this.plugin.manifest.version}. The manager is committed in the vault, so push after updating.`
        )
        .addButton((b) => b.setButtonText("Update manager").onClick(() => void this.plugin.updateSelf(self)));
    }

    const table = el.createEl("table", { cls: "odd-manager-table" });
    const head = table.createEl("tr");
    for (const h of ["Plugin", "Pinned", "Installed", "Latest", "Use"]) head.createEl("th", { text: h });
    for (const r of rows) {
      const tr = table.createEl("tr");
      tr.createEl("td", { text: r.id });
      tr.createEl("td", { text: r.locked ?? "–" });
      tr.createEl("td", { text: r.installed ?? "–" });
      const latest = tr.createEl("td", { text: r.latest ?? "?" });
      if (r.locked && r.latest && compareVersions(r.latest, r.locked) > 0) latest.addClass("odd-manager-outdated");
      const toggle = tr.createEl("td").createEl("input", { type: "checkbox" });
      toggle.checked = r.locked !== undefined;
      toggle.disabled = !r.latest && r.locked === undefined;
      toggle.onchange = async () => {
        try {
          await this.plugin.setLocked(r.id, toggle.checked);
        } catch (e) {
          new Notice(e instanceof Error ? e.message : String(e));
        }
        await this.loadTable(el);
      };
    }
    if (rows.length === 0) new Setting(el).setName("Team plugins").setDesc("No team plugins published yet.");
  }
}
