// Personal settings, kept on this device (local storage): a plugin's data.json is committed and
// shared with the whole team, and these are each person's own choices.
import {
  loadLocal,
  settingsFootnote,
  settingsHowItWorks,
  settingsIntro,
  settingsSection
} from "@oddsidian/shared/obsidian";
import { type App, Notice, PluginSettingTab, Setting } from "obsidian";
import type ActivityPlugin from "./main";

export type Amount = "less" | "normal" | "more";

/** About how many file changes the feed walks back to. */
export const AMOUNT_BUDGET: Record<Amount, number> = { less: 300, normal: 1000, more: 3000 };
/** The feed always shows at least this many days. */
export const MIN_DAYS = 7;
const MONTHS = [1, 3, 6, 12] as const;

export interface ActivitySettings {
  openAtStartup: boolean;
  showMine: boolean;
  amount: Amount;
  maxMonths: number;
}

const DEFAULTS: ActivitySettings = { openAtStartup: true, showMine: true, amount: "normal", maxMonths: 6 };
const KEY = "odd-activity:settings";

export function loadSettings(app: App): ActivitySettings {
  const raw = loadLocal<Partial<ActivitySettings>>(app, KEY, {});
  const s = { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
  if (!(s.amount in AMOUNT_BUDGET)) s.amount = DEFAULTS.amount;
  if (!(MONTHS as readonly number[]).includes(s.maxMonths)) s.maxMonths = DEFAULTS.maxMonths;
  return s;
}

function saveSettings(app: App, s: ActivitySettings) {
  app.saveLocalStorage(KEY, s);
}

export class ActivitySettingTab extends PluginSettingTab {
  override icon = "house";

  constructor(
    app: App,
    private readonly plugin: ActivityPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl } = this;
    containerEl.empty();
    const s = loadSettings(this.app);
    const set = (change: Partial<ActivitySettings>, refetch = false) => {
      saveSettings(this.app, { ...loadSettings(this.app), ...change });
      this.plugin.settingsChanged(refetch);
    };

    settingsIntro(
      containerEl,
      "Odd Activity",
      "Gives you a homepage with the latest changes and activity of everyone in the vault."
    );

    settingsSection(containerEl, "mine");
    new Setting(containerEl)
      .setName("Open when Obsidian starts")
      .setDesc("Show the activity page every time you open the vault.")
      .addToggle((t) => t.setValue(s.openAtStartup).onChange((v) => set({ openAtStartup: v })));

    new Setting(containerEl)
      .setName("Show my own activity")
      .setDesc("Include what you did yourself. It's never marked as new.")
      .addToggle((t) => t.setValue(s.showMine).onChange((v) => set({ showMine: v })));

    new Setting(containerEl)
      .setName("History to load")
      .setDesc(
        "More shows a longer stretch of the past, but the activity page takes longer to open. It always " +
          "shows at least the last 7 days, and Show older at its bottom loads more."
      )
      .addDropdown((d) =>
        d
          .addOptions({ less: "Less", normal: "Normal", more: "More" })
          .setValue(s.amount)
          .onChange((v) => set({ amount: v as Amount }, true))
      );

    new Setting(containerEl)
      .setName("Go back at most")
      .setDesc("Never show activity older than this.")
      .addDropdown((d) =>
        d
          .addOptions(Object.fromEntries(MONTHS.map((m) => [String(m), m === 1 ? "1 month" : `${m} months`])))
          .setValue(String(s.maxMonths))
          .onChange((v) => set({ maxMonths: Number(v) }, true))
      );

    new Setting(containerEl)
      .setName("Reset activity page")
      .setDesc(
        "Clears the cache, works out the activity page again from the history, and forgets what you marked as seen."
      )
      .addButton((b) =>
        b.setButtonText("Reset").onClick(async () => {
          b.setDisabled(true).setButtonText("Resetting…");
          try {
            await this.plugin.rebuildCache();
          } catch (e) {
            console.error("[odd-activity]", e);
            new Notice("Couldn't reset the activity page. Close Obsidian's settings and try again.");
          } finally {
            b.setDisabled(false).setButtonText("Reset");
          }
        })
      );

    settingsHowItWorks(containerEl, [
      [
        "Activity page",
        "Opens when Obsidian starts (and from the Activity button in the left bar) with the recent changes " +
          "to the vault, comments and mentions."
      ]
    ]);
    settingsFootnote(
      containerEl,
      "Works with Odd Git Sync, which provides the history of changes, and Odd Comments for comments and mentions."
    );
  }
}
