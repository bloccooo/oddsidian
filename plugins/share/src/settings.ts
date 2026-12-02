import { shortCommit } from "@oddsidian/shared";
import { settingsFootnote, settingsHowItWorks, settingsIntro, settingsSection } from "@oddsidian/shared/obsidian";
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

    settingsIntro(
      containerEl,
      "Odd Share",
      "Lets you share notes, files and folders with people outside the team as web pages, through a secret link."
    );

    const c = this.plugin.connection();
    new Setting(containerEl).setName("Publishing").setHeading();
    new Setting(containerEl)
      .setName("Relay")
      .setDesc(
        c
          ? `Links point to ${c.url}/${c.vault}/… (set in Odd Manager).`
          : "Relay features are off or not set up: shares are saved, but there are no links yet."
      )
      .addButton((b) => b.setButtonText("Open Odd Manager settings").onClick(() => this.plugin.openRelaySettings()));
    if (c) this.displayPublished(containerEl);

    settingsSection(containerEl, "vault");
    new Setting(containerEl)
      .setName("Site name")
      .setDesc("Shown at the top of shared pages. Visitors see it after the next sync.")
      .addText((t) =>
        t
          .setPlaceholder(this.plugin.connection()?.vault ?? "Blocco")
          .setValue(this.plugin.settings.siteName)
          .onChange(async (v) => {
            this.plugin.settings.siteName = v.trim();
            await this.plugin.saveSettings();
          })
      );

    settingsHowItWorks(containerEl, [
      [
        "Share a file or folder",
        "Make a shared page from a single file or a whole folder: the share button at the top right of a note, " +
          "or right-click a folder → Share folder…"
      ],
      [
        "Shared pages",
        "They update by themselves after every sync. The Shares panel (the cloud in the left bar) manages " +
          "what's in each one, and its link can stop working on a date you choose."
      ],
      ["What visitors see", "Shared pages are read-only, and can be a simpler version of what you see in Obsidian."]
    ]);
    settingsFootnote(containerEl, "Needs Odd Manager's relay, which publishes the shared pages.");
  }

  /** Which version of the vault the relay serves, with a button for troubleshooting. */
  private displayPublished(containerEl: HTMLElement) {
    const status = new Setting(containerEl)
      .setName("Published version")
      .setDesc("Checking…")
      .addButton((b) =>
        b.setButtonText("Trigger share sync").onClick(async () => {
          status.setDesc("Syncing shares…");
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
        `Shared pages show the vault as of version ${shortCommit(st.status.head)} (fetched ${when}). ` +
          "This updates by itself after every sync."
      );
    } else row.setDesc("The relay is still getting a first copy of the vault.");
  }
}
