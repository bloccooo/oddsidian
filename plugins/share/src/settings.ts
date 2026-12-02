import { shortCommit } from "@oddsidian/shared";
import { type App, PluginSettingTab, Setting } from "obsidian";
import type SharePlugin from "./main";

/**
 * Saved in data.json, which is committed: shared by the whole team, and read by the relay from
 * its copy of the vault (`.obsidian/plugins/odd-share/data.json`). No secrets here.
 */
export interface ShareSettings {
  /** Shown in the share site's header, e.g. "Blocco · Cembro". Empty = the vault name. */
  siteName: string;
}

export const DEFAULT_SETTINGS: ShareSettings = {
  siteName: ""
};

export class ShareSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: SharePlugin
  ) {
    super(app, plugin);
  }

  override display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("How sharing works")
      .setDesc(
        "Right-click a page, file or folder → Share… to put it in a share. Each share has one secret link: " +
          "anyone with it can see what's in the share, as last pushed with Sync. Folders are shared with " +
          "everything inside, including what's added later. Hidden files (comments, settings) never are."
      );

    new Setting(containerEl)
      .setName("Site name")
      .setDesc("Shown at the top of shared pages. Shared with the team; visitors see it after the next sync.")
      .addText((t) =>
        t
          .setPlaceholder(this.plugin.connection()?.vault ?? "Blocco")
          .setValue(this.plugin.settings.siteName)
          .onChange(async (v) => {
            this.plugin.settings.siteName = v.trim();
            await this.plugin.saveSettings();
          })
      );

    const c = this.plugin.connection();
    new Setting(containerEl)
      .setName("Relay")
      .setDesc(
        c
          ? `Links point to ${c.url}/${c.vault}/… (set in Odd Manager).`
          : "Relay features are off or not set up: shares are saved, but there are no links yet."
      )
      .addButton((b) => b.setButtonText("Open Odd Manager settings").onClick(() => this.plugin.openRelaySettings()));

    if (!c) return;
    const status = new Setting(containerEl)
      .setName("Published version")
      .setDesc("Checking…")
      .addButton((b) =>
        b.setButtonText("Publish now").onClick(async () => {
          status.setDesc("Publishing…");
          await this.plugin.publishNow(false);
          this.showStatus(status);
        })
      );
    void this.plugin.checkRelay().then(() => this.showStatus(status));
  }

  /** What the relay serves. Shares publish by themselves after every sync; this is for checking. */
  private showStatus(row: Setting) {
    const st = this.plugin.relayState;
    row.descEl.removeClass("mod-warning");
    if (!st) row.setDesc("Unknown.");
    else if (st.error) {
      row.setDesc(`Problem: ${st.error}`);
      row.descEl.addClass("mod-warning");
    } else if (st.status?.head) {
      const when = st.status.pulledAt ? new Date(st.status.pulledAt).toLocaleString() : "?";
      row.setDesc(
        `Shared pages show the vault as of commit ${shortCommit(st.status.head)} (fetched ${when}). ` +
          "This updates by itself after every sync."
      );
    } else row.setDesc("The relay is still getting a first copy of the vault.");
  }
}
