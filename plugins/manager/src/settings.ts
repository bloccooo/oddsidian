import { MANAGER_PLUGIN_ID, TESTED_OBSIDIAN_VERSION, compareVersions, shortCommit } from "@oddsidian/shared";
import { type App, Notice, PluginSettingTab, Setting, apiVersion } from "obsidian";
import type ManagerPlugin from "./main";

/** Saved in data.json, which is committed: shared by the whole team. No secrets here. */
export interface ManagerSettings {
  /** Relay features (share site, later presence) and plugin downloads through the relay. */
  useRelay: boolean;
  relayUrl: string;
  /** This vault's name on the relay (`cembro`): must match the relay's vault list. */
  vault: string;
}

export const DEFAULT_SETTINGS: ManagerSettings = {
  useRelay: false,
  relayUrl: "",
  vault: ""
};

/** Reads data.json. Older versions had only `relayUrl`: a set URL means the relay was in use. */
export function loadManagerSettings(raw: unknown): ManagerSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof ManagerSettings, unknown>>;
  const relayUrl = typeof r.relayUrl === "string" ? r.relayUrl : "";
  return {
    useRelay: typeof r.useRelay === "boolean" ? r.useRelay : relayUrl !== "",
    relayUrl,
    vault: typeof r.vault === "string" ? r.vault : ""
  };
}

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

    this.displayRelay(containerEl.createDiv());

    new Setting(containerEl).setName("Team plugins").setHeading();
    new Setting(containerEl)
      .setName("Pinned versions")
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

  /** The Relay section: one connection used by every Odd plugin that needs the relay. */
  private displayRelay(el: HTMLElement) {
    el.empty();
    const s = this.plugin.settings;
    new Setting(el).setName("Relay").setHeading();
    new Setting(el)
      .setName("Use relay features")
      .setDesc(
        "The relay is the team's server. It publishes shared pages (Odd Share) and will show who's online. " +
          "When on, team plugins are also downloaded through it. When off, they come straight from GitHub. " +
          "Shared with the team."
      )
      .addToggle((t) =>
        t.setValue(s.useRelay).onChange(async (v) => {
          s.useRelay = v;
          await this.plugin.saveSettings();
          this.displayRelay(el);
        })
      );
    if (!s.useRelay) return;

    new Setting(el)
      .setName("Relay URL")
      .setDesc("Shared with the team (saved in the vault).")
      .addText((t) =>
        t
          .setPlaceholder("https://oddsidian.blocco.studio")
          .setValue(s.relayUrl)
          .onChange(async (v) => {
            s.relayUrl = v.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(el)
      .setName("Vault name")
      .setDesc("This vault's name on the relay, as set up on the server (for example cembro). Shared with the team.")
      .addText((t) =>
        t
          .setPlaceholder("cembro")
          .setValue(s.vault)
          .onChange(async (v) => {
            s.vault = v.trim().toLowerCase();
            await this.plugin.saveSettings();
          })
      );

    new Setting(el)
      .setName("Team token")
      .setDesc("Personal to this device; never saved in the vault. Ask a teammate for it.")
      .addText((t) => {
        t.inputEl.type = "password";
        t.setValue(this.plugin.token).onChange((v) => this.plugin.saveToken(v));
      });

    const check = new Setting(el)
      .setName("Connection")
      .setDesc("Check that the relay knows this vault and accepts the token.")
      .addButton((b) =>
        b.setButtonText("Check").onClick(async () => {
          check.descEl.removeClass("mod-warning");
          check.setDesc("Checking…");
          const problem = this.plugin.relaySetupProblem();
          if (problem) {
            check.setDesc(problem);
            check.descEl.addClass("mod-warning");
            return;
          }
          try {
            const st = await this.plugin.vaultStatus();
            if (st.error) {
              check.setDesc(`Connected, but the relay can't get the vault from git: ${st.error}`);
              check.descEl.addClass("mod-warning");
            } else if (!st.head) {
              check.setDesc("Connected. The relay is still getting a first copy of the vault.");
            } else {
              const when = st.pulledAt ? new Date(st.pulledAt).toLocaleString() : "?";
              check.setDesc(`Connected ✓ The relay has the vault up to ${shortCommit(st.head)} (updated ${when}).`);
            }
          } catch (e) {
            check.setDesc(e instanceof Error ? e.message : String(e));
            check.descEl.addClass("mod-warning");
          }
        })
      );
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
      if (r.retired !== undefined) {
        this.retiredRow(tr, r.id, r.retired, r.locked, r.installed, el);
        continue;
      }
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

  /** A plugin we stopped publishing that's still here: say why, and offer to remove it. */
  private retiredRow(
    tr: HTMLElement,
    id: string,
    reason: string,
    locked: string | undefined,
    installed: string | undefined,
    el: HTMLElement
  ) {
    tr.addClass("odd-manager-retired");
    const name = tr.createEl("td", { text: id });
    name.createDiv({ cls: "odd-manager-retired-note", text: `No longer used. ${reason}` });
    tr.createEl("td", { text: locked ?? "–" });
    tr.createEl("td", { text: installed ?? "–" });
    tr.createEl("td", { text: "–" });
    const remove = tr.createEl("td").createEl("button", { text: "Remove" });
    remove.setAttr("aria-label", "Turn it off and delete its files" + (locked ? ", and unpin it for the team" : ""));
    remove.onclick = async () => {
      remove.disabled = true;
      try {
        await this.plugin.removeRetired(id);
      } catch (e) {
        new Notice(e instanceof Error ? e.message : String(e));
      }
      await this.loadTable(el);
    };
  }
}
