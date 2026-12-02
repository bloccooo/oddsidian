// Personal settings, kept on this device (local storage): a plugin's data.json is committed and
// shared with the whole team, and these are each person's own choices.
import { loadLocal, settingsHowItWorks, settingsIntro } from "@oddsidian/shared/obsidian";
import { type App, PluginSettingTab, Setting } from "obsidian";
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
      "A tab with what the team did, newest first: mentions for you, comments, file changes and plugin updates."
    );

    new Setting(containerEl)
      .setName("Open when Obsidian starts")
      .setDesc(
        "Show the Activity tab every time you open the vault. The Activity button in the left bar opens it " +
          "any time. Only on this computer."
      )
      .addToggle((t) => t.setValue(s.openAtStartup).onChange((v) => set({ openAtStartup: v })));

    new Setting(containerEl)
      .setName("Show my own activity")
      .setDesc("Include what you did yourself. It's never marked as new. Only on this computer.")
      .addToggle((t) => t.setValue(s.showMine).onChange((v) => set({ showMine: v })));

    new Setting(containerEl)
      .setName("How much to show")
      .setDesc(
        "When the team is busy the feed covers fewer days, when it's quiet it goes back further. " +
          "It always covers the last 7 days. Show older at the bottom of the tab goes further. Only on this computer."
      )
      .addDropdown((d) =>
        d
          .addOptions({ less: "Less", normal: "Normal", more: "More" })
          .setValue(s.amount)
          .onChange((v) => set({ amount: v as Amount }, true))
      );

    new Setting(containerEl)
      .setName("Go back at most")
      .setDesc("Only on this computer.")
      .addDropdown((d) =>
        d
          .addOptions(Object.fromEntries(MONTHS.map((m) => [String(m), m === 1 ? "1 month" : `${m} months`])))
          .setValue(String(s.maxMonths))
          .onChange((v) => set({ maxMonths: Number(v) }, true))
      );

    new Setting(containerEl)
      .setName("Clear the activity cache")
      .setDesc(
        "The tab keeps a small summary of recent history on this computer so it opens fast. Clearing it " +
          "is safe: the history is read again right away. Only the exact spots where you marked things as " +
          "seen are forgotten (what's new and what's seen stays roughly the same)."
      )
      .addButton((b) =>
        b.setButtonText("Clear cache").onClick(async () => {
          b.setDisabled(true).setButtonText("Clearing…");
          await this.plugin.rebuildCache();
          b.setDisabled(false).setButtonText("Clear cache");
        })
      );

    settingsHowItWorks(containerEl, [
      [
        "What's in the feed",
        "Comments and replies, plugin updates and shared settings changes, and file changes (added, edited, " +
          "renamed, deleted), newest first. File changes are summed up per person and work session: a session " +
          "lasts until they pause for about 7 hours."
      ],
      [
        "Mentions for you",
        "Comments where someone @mentioned you stay pinned on top until you tick ✓ (Mark as seen) on them."
      ],
      [
        "New and seen",
        "Things that arrived since you last looked are marked new. Click one, or Mark all as seen, and it " +
          "turns grey: nothing leaves the feed."
      ],
      ["Filters", "The buttons at the top show only comments and mentions, plugins and settings, or files."],
      ["Needs", "Odd Git Sync to read the history, and Odd Comments for comments and mentions."]
    ]);
  }
}
