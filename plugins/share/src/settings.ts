import { shortCommit } from "@oddsidian/shared";
import { settingsHowItWorks, settingsIntro } from "@oddsidian/shared/obsidian";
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
      "Share pages, files and folders with people outside the team through a secret link."
    );

    new Setting(containerEl)
      .setName("Site name")
      .setDesc("Shown at the top of shared pages. Visitors see it after the next sync. Shared with the team.")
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

    if (c) this.displayPublished(containerEl);

    settingsHowItWorks(containerEl, [
      [
        "Share something",
        "Click the share button at the top right of a page, or right-click a page, file or folder → Share…, " +
          "then pick what goes in it. The link is copied for you."
      ],
      [
        "The secret link",
        "Anyone with the link sees what's in the share, as last pushed with Sync. A share can stop working " +
          "on a date you choose, and New link (in its settings) turns off the old one."
      ],
      [
        "What's shared",
        "Folders are shared with everything inside, including what's added later. Hidden files (comments, " +
          "profiles, settings) never are."
      ],
      [
        "The Shares panel",
        "The cloud in the left bar lists every share with its link and content. Shared pages and files get " +
          "the same cloud in the file list."
      ]
    ]);
  }

  /** Which version of the vault the relay serves, with a button for troubleshooting. */
  private displayPublished(containerEl: HTMLElement) {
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
        `Shared pages show the vault as of version ${shortCommit(st.status.head)} (fetched ${when}). ` +
          "This updates by itself after every sync."
      );
    } else row.setDesc("The relay is still getting a first copy of the vault.");
  }
}
