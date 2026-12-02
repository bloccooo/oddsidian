import { type App, Plugin, PluginSettingTab, Setting } from "obsidian";
import { settingsHowItWorks, settingsIntro, toggleSetting } from "@oddsidian/shared/obsidian";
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
  /** Corner handle on pictures in notes. */
  dragResize: boolean;
}

const DEFAULT_SETTINGS: ImagesSettings = {
  autoConvert: true,
  maxSide: 2560,
  quality: 80,
  dragResize: true
};

export default class ImagesPlugin extends Plugin {
  override settings: ImagesSettings = DEFAULT_SETTINGS;
  private convert: AutoConvert | null = null;

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ImagesSettings> | null) };
    this.addSettingTab(new ImagesSettingTab(this.app, this));
    this.convert = new AutoConvert(this);
    this.convert.load();
    new DragResize(this).load();
  }

  /**
   * Public, for other Odd plugins (Odd Explorer's paste): vault paths of files or folders just
   * added by this person. Their pictures get converted like dropped ones.
   */
  filesAdded(paths: string[]) {
    this.convert?.filesAdded(paths);
  }

  async persistSettings() {
    await this.saveData(this.settings);
  }
}

class ImagesSettingTab extends PluginSettingTab {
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
      "Resize pictures in a note by dragging their corner, and save added pictures as smaller files."
    );
    const save = () => this.plugin.persistSettings();

    new Setting(el).setName("Resizing").setHeading();
    toggleSetting(
      el,
      "Drag a picture's corner to resize it",
      "Shows a handle in the bottom-right corner of pictures in notes. Shared with the team.",
      s.dragResize,
      async (v) => {
        s.dragResize = v;
        await save();
      }
    );

    new Setting(el).setName("Smaller pictures").setHeading();
    toggleSetting(
      el,
      "Make added pictures smaller",
      "Pictures you paste or drop are saved as WebP files. Shared with the team.",
      s.autoConvert,
      async (v) => {
        s.autoConvert = v;
        await save();
      }
    );
    new Setting(el)
      .setName("Largest size")
      .setDesc(
        "Bigger pictures are scaled down so their longest side is at most this many pixels. Shared with the team."
      )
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
      .setDesc(
        "Lower makes smaller files with less detail. 80 looks the same as the original for most pictures. " +
          "Shared with the team."
      )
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
      [
        "Resize a picture",
        "Hover a picture in a note and drag the handle in its bottom-right corner. The new width is saved in " +
          "the note, so the picture keeps its shape. ⌘Z undoes it."
      ],
      [
        "Smaller pictures",
        "Pictures you paste or drop (into a note, a canvas or the file list) are saved as WebP: same look, " +
          "transparency kept, much smaller files. Animated pictures, SVGs and files named like “photo.raw.jpg” " +
          "are left as they are."
      ],
      [
        "Pictures already in the vault",
        "Right-click a picture, a folder or several files → Make pictures smaller. Notes linking to them are updated."
      ]
    ]);
  }
}
