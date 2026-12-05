import { MANAGER_PLUGIN_ID, TESTED_OBSIDIAN_VERSION, compareVersions, describeVaultStatus } from "@oddsidian/shared";
import { type App, type ButtonComponent, Notice, PluginSettingTab, Setting, apiVersion } from "obsidian";
import type { default as ManagerPlugin, PluginStatus } from "./main";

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
  override icon = "package";

  constructor(
    app: App,
    private readonly plugin: ManagerPlugin
  ) {
    super(app, plugin);
  }

  /** Top of the tab: "Odd Manager x.y.z is available", filled once the registry is fetched. */
  private updateEl!: HTMLElement;
  private tableEl!: HTMLElement;
  private refreshButton?: ButtonComponent;
  private installButton?: ButtonComponent;
  private updateButton?: ButtonComponent;
  /** Install now / Update all is running: the header buttons stay off until it's done. */
  private working = false;
  /** Bumped on each refresh so a slow, older refresh can't overwrite a newer one. */
  private refreshRun = 0;

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();
    this.updateEl = containerEl.createDiv({ cls: "odd-manager-self-update" });

    new Setting(containerEl).setName("Team plugins").setHeading();
    new Setting(containerEl)
      .setName("Pinned versions")
      .setDesc(
        "Everyone gets the same versions of the team plugins. After changing them here, sync so teammates get them."
      )
      .addButton((b) => {
        this.refreshButton = b;
        b.setButtonText("Refresh").onClick(() => void this.refresh());
      })
      .addButton((b) => {
        this.installButton = b;
        b.setButtonText("Install now")
          .setTooltip("Install the pinned versions on this computer (doesn't change them for the team)")
          .onClick(() => void this.busyAction(b, "Installing…", () => this.plugin.installFromLockfile(true)));
      })
      .addButton((b) => {
        this.updateButton = b;
        b.setButtonText("Update all")
          .setTooltip("Pin every team plugin to its latest version, then install")
          .setCta()
          .onClick(() => void this.busyAction(b, "Updating…", () => this.plugin.updateAll()));
      });

    this.tableEl = containerEl.createDiv();
    new Setting(this.tableEl).setName("Team plugins").setDesc("Loading…");

    // The heading sits outside the re-rendered box so it keeps Obsidian's usual gap above headings.
    new Setting(containerEl).setName("Relay").setHeading();
    this.displayRelay(containerEl.createDiv());

    new Setting(containerEl).setName("Obsidian").setHeading();
    const same = compareVersions(apiVersion, TESTED_OBSIDIAN_VERSION) === 0;
    const version = new Setting(containerEl)
      .setName(`Tested with Obsidian ${TESTED_OBSIDIAN_VERSION}`)
      .setDesc(
        `Keep this version and turn off automatic updates (Settings → General) so everything keeps working. ` +
          (same ? "You're on it. ✓" : `You have ${apiVersion}: some things may not work as expected.`)
      );
    if (!same) version.descEl.addClass("mod-warning");

    void this.refresh();
  }

  /** The Relay section: one connection used by every Odd plugin that needs the relay. */
  private displayRelay(el: HTMLElement) {
    el.empty();
    const s = this.plugin.settings;
    new Setting(el)
      .setName("Use relay features")
      .setDesc(
        "The relay is the team's server: it publishes shared pages (Odd Share) and shows who's around " +
          "(Odd Presence). Team plugins are also downloaded through it; when off, they come straight from " +
          "GitHub."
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
      .setDesc("The relay's address.")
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
      .setDesc("This vault's name on the relay, as set up on the server (for example cembro).")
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
      .setDesc("The password to the relay. Ask a teammate for it: everyone enters it on their own computer.")
      .addText((t) => {
        t.inputEl.type = "password";
        t.setValue(this.plugin.token).onChange((v) => this.plugin.saveToken(v));
      });

    const check = new Setting(el)
      .setName("Connection")
      .setDesc("Check that the relay knows this vault and accepts the team token.")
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
            check.setDesc(`Connected${st.error ? "," : " ✓"} ${describeVaultStatus(st)}`);
            if (st.error) check.descEl.addClass("mod-warning");
          } catch (e) {
            check.setDesc(e instanceof Error ? e.message : String(e));
            check.descEl.addClass("mod-warning");
          }
        })
      );
  }

  /** Runs Install now / Update all with every header button off and `label` on the clicked one. */
  private async busyAction(button: ButtonComponent, label: string, fn: () => Promise<void>) {
    if (this.working) return;
    this.working = true;
    const text = button.buttonEl.textContent ?? "";
    const buttons = [this.refreshButton, this.installButton, this.updateButton];
    for (const b of buttons) b?.setDisabled(true);
    button.setButtonText(label);
    try {
      await fn();
    } finally {
      this.working = false;
      button.setButtonText(text);
      for (const b of buttons) b?.setDisabled(false);
      await this.refresh();
    }
  }

  /**
   * Fetches the registry, then swaps in the new update banner and table in one go.
   * The old table stays on screen while checking, so the layout doesn't jump.
   */
  private async refresh() {
    const run = ++this.refreshRun;
    this.refreshButton?.setDisabled(true).setButtonText("Checking…");
    this.updateEl.replaceChildren(this.renderSelfUpdate(true));
    let registryError = "";
    try {
      await this.plugin.fetchRegistry();
    } catch (e) {
      registryError = e instanceof Error ? e.message : String(e);
    }
    const rows = await this.plugin.status();
    if (run !== this.refreshRun) return;
    this.refreshButton?.setDisabled(this.working).setButtonText("Refresh");

    this.updateEl.replaceChildren(this.renderSelfUpdate(false));
    const next = createDiv();
    this.renderTable(next, rows, registryError);
    this.tableEl.replaceChildren(...Array.from(next.childNodes));
  }

  /**
   * The box at the top about the manager itself: "Checking…" with a spinner, "up to date", or
   * (accented border) "Odd Manager x.y.z is available" with its update button, which becomes
   * "Restart Obsidian" once the new version is downloaded.
   */
  private renderSelfUpdate(checking: boolean): HTMLElement {
    const box = createDiv();
    const row = new Setting(box);
    const mine = this.plugin.manifest.version;
    const downloaded = this.plugin.selfUpdatedTo;
    if (downloaded) {
      row.settingEl.addClass("is-available");
      row
        .setName(`Odd Manager ${downloaded} is ready`)
        .setDesc("Restart Obsidian to start using it, then update the other plugins and sync.")
        .addButton((b) =>
          b
            .setButtonText("Restart Obsidian")
            .setCta()
            .onClick(() => this.plugin.restartObsidian())
        );
      return box;
    }
    if (checking) {
      row.setName("Checking for a new Odd Manager…");
      row.nameEl.prepend(createSpan({ cls: "odd-manager-spinner" }));
      return box;
    }
    const self = this.plugin.registry?.plugins[MANAGER_PLUGIN_ID]?.latest;
    if (!self) {
      row.setName("Couldn't check for a new Odd Manager").setDesc(`You have ${mine}.`);
      return box;
    }
    if (compareVersions(self, mine) <= 0) {
      row.setName("Odd Manager is up to date").setDesc(`You have the latest version (${mine}).`);
      return box;
    }
    row.settingEl.addClass("is-available");
    row
      .setName(`Odd Manager ${self} is available`)
      .setDesc(
        `You have ${mine}. Update the manager first, then the other plugins. ` +
          "The manager is saved in the vault, so sync after updating."
      )
      .addButton((b) =>
        b
          .setButtonText("Update manager")
          .setCta()
          .onClick(async () => {
            b.setDisabled(true).setButtonText("Updating…");
            try {
              await this.plugin.updateSelf(self);
            } catch (e) {
              console.error("[odd-manager] self-update failed", e);
              new Notice(`Couldn't update Odd Manager. ${e instanceof Error ? e.message : String(e)}`, 10_000);
            }
            // Redraws this box (and the button) from scratch.
            await this.refresh();
          })
      );
    return box;
  }

  private renderTable(el: HTMLElement, rows: PluginStatus[], registryError: string) {
    if (registryError) {
      const from = this.plugin.downloadSource === "relay" ? "the relay" : "GitHub";
      const row = new Setting(el).setName(`Couldn't reach ${from}`).setDesc(registryError);
      row.descEl.addClass("mod-warning");
    }

    const table = el.createEl("table", { cls: "odd-manager-table" });
    const head = table.createEl("tr");
    for (const h of ["Plugin", "Pinned", "Installed", "Latest", "Use"]) head.createEl("th", { text: h });
    for (const r of rows) {
      const tr = table.createEl("tr");
      if (r.retired !== undefined) {
        this.retiredRow(tr, r.id, r.retired, r.locked, r.installed);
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
        toggle.disabled = true; // the refresh below redraws the table
        try {
          await this.plugin.setLocked(r.id, toggle.checked);
        } catch (e) {
          console.error(`[odd-manager] couldn't change ${r.id}`, e);
          new Notice(`Couldn't change ${r.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
        await this.refresh();
      };
    }
    // Not when the list is empty only because the registry couldn't be fetched.
    if (rows.length === 0 && !registryError)
      new Setting(el).setName("Team plugins").setDesc("No team plugins published yet.");
  }

  /** A plugin we stopped publishing that's still here: say why, and offer to remove it. */
  private retiredRow(
    tr: HTMLElement,
    id: string,
    reason: string,
    locked: string | undefined,
    installed: string | undefined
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
        console.error(`[odd-manager] couldn't remove ${id}`, e);
        new Notice(`Couldn't remove ${id}. Try again, or restart Obsidian first.`);
      }
      await this.refresh();
    };
  }
}
