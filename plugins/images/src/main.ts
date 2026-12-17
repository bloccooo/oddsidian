import { type App, Plugin, PluginSettingTab, Setting } from "obsidian";
import {
  loadSettings,
  settingsHowItWorks,
  settingsIntro,
  settingsSection,
  toggleSetting
} from "@oddsidian/shared/obsidian";
import { useNearestMediaFolder } from "./attachments/nearest";
import { AutoConvert } from "./convert/controller";
import { DragResize } from "./resize/controller";

/** Shared with the team (data.json is committed). */
export interface ImagesSettings {
  /** Turn pictures this person adds into WebP. */
  autoConvert: boolean;
  /** Longest side in px; bigger pictures are scaled down. */
  maxSide: number;
  /** WebP quality, 1–100. */
  quality: number;
}

const DEFAULT_SETTINGS: ImagesSettings = {
  autoConvert: true,
  maxSide: 2560,
  quality: 80
};

export default class ImagesPlugin extends Plugin {
  override settings: ImagesSettings = DEFAULT_SETTINGS;
  private convert: AutoConvert | null = null;

  override async onload() {
    this.settings = await loadSettings<ImagesSettings>(this, DEFAULT_SETTINGS);
    this.addSettingTab(new ImagesSettingTab(this.app, this));
    this.convert = new AutoConvert(this);
    this.convert.load();
    new DragResize(this).load();
    // Added files go to the closest "Media" folder above the note (see attachments/nearest.ts).
    this.register(useNearestMediaFolder(this.app));
  }

  /**
   * Public, for other Odd plugins (Odd Explorer's paste): vault paths of files or folders just
   * added by this person. Their pictures get converted like dropped ones.
   */
  filesAdded(paths: string[]) {
    this.convert?.filesAdded(paths);
  }

  /**
   * Public, for other Odd plugins (Odd Gallery's ⋯ menu): converts the pictures among these vault
   * paths (files or folders) to smaller WebP files, with progress notices.
   */
  async makePicturesSmaller(paths: string[]) {
    const items = paths.map((p) => this.app.vault.getAbstractFileByPath(p)).filter((f) => f !== null);
    await this.convert?.convertByHand(items);
  }

  async persistSettings() {
    await this.saveData(this.settings);
  }
}

class ImagesSettingTab extends PluginSettingTab {
  override icon = "image";

  constructor(
    app: App,
    private readonly plugin: ImagesPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl: el } = this;
    const s = this.plugin.settings;
    el.empty();
    settingsIntro(
      el,
      "Odd Images",
      "Lets you resize pictures in your notes, and keeps the vault light by saving added pictures as smaller files."
    );
    const save = () => this.plugin.persistSettings();

    settingsSection(el, "vault");
    toggleSetting(
      el,
      "Make added pictures smaller",
      "Pictures you paste or drop are saved as WebP files.",
      s.autoConvert,
      async (v) => {
        s.autoConvert = v;
        await save();
      }
    );
    new Setting(el)
      .setName("Largest size")
      .setDesc("Bigger pictures are scaled down so their longest side is at most this many pixels.")
      .addText((t) => {
        t.inputEl.type = "number";
        t.setValue(String(s.maxSide)).onChange(async (v) => {
          const n = Math.round(Number(v));
          if (!Number.isFinite(n) || n < 64) return;
          s.maxSide = n;
          await save();
        });
      });
    new Setting(el)
      .setName("Quality")
      .setDesc("Lower makes smaller files with less detail. 80 looks the same as the original for most pictures.")
      .addSlider((sl) =>
        sl
          .setLimits(40, 100, 5)
          .setValue(s.quality)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.quality = v;
            await save();
          })
      );

    settingsHowItWorks(el, [
      ["Resize a picture", "Hover a picture in a note and drag the handle in its bottom-right corner. ⌘Z undoes it."],
      [
        "Smaller pictures",
        "Pictures you paste or drop (into a note, a canvas or the file list) are saved as WebP: same look, " +
          "transparency kept, much smaller files. Animated pictures, SVGs and files named like “photo.raw.jpg” " +
          "are left as they are. For pictures already in the vault: the ⋯ menu of a gallery or of a picture's " +
          "tab → Make pictures smaller."
      ],
      [
        "Where added files go",
        "Pictures and other files you add to a note go to the closest “Media” folder above that note. " +
          "If there's none, they go to the “Media” folder at the top of the vault. To give a project its own, " +
          "make a folder called “Media” inside it."
      ]
    ]);
  }
}
