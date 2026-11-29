import { type App, Plugin, PluginSettingTab, Setting } from "obsidian";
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
    const { containerEl } = this;
    const s = this.plugin.settings;
    containerEl.empty();

    new Setting(containerEl).setName("Resizing").setHeading();
    new Setting(containerEl)
      .setName("Drag a picture's corner to resize it")
      .setDesc(
        "Hover a picture in a note and drag the handle in its bottom-right corner. The new width is saved " +
          "in the note. Shared with the team."
      )
      .addToggle((t) =>
        t.setValue(s.dragResize).onChange(async (v) => {
          s.dragResize = v;
          await this.plugin.persistSettings();
        })
      );

    new Setting(containerEl).setName("Smaller pictures").setHeading();
    new Setting(containerEl)
      .setName("Make added pictures smaller")
      .setDesc(
        "Pictures you paste or drop (into a note, a canvas or the file list) are saved as WebP: same look, " +
          "transparency kept, much smaller files. Animated pictures, SVGs and files named like “photo.raw.jpg” " +
          "are left as they are. Shared with the team."
      )
      .addToggle((t) =>
        t.setValue(s.autoConvert).onChange(async (v) => {
          s.autoConvert = v;
          await this.plugin.persistSettings();
        })
      );
    new Setting(containerEl)
      .setName("Largest size")
      .setDesc("Bigger pictures are scaled down so their longest side is at most this many pixels.")
      .addText((t) => {
        t.inputEl.type = "number";
        t.setValue(String(s.maxSide)).onChange(async (v) => {
          const n = Math.round(Number(v));
          if (!Number.isFinite(n) || n < 64) return;
          s.maxSide = n;
          await this.plugin.persistSettings();
        });
      });
    new Setting(containerEl)
      .setName("Quality")
      .setDesc("Lower makes smaller files with less detail. 80 looks the same as the original for most pictures.")
      .addSlider((sl) =>
        sl
          .setLimits(40, 100, 5)
          .setValue(s.quality)
          .setDynamicTooltip()
          .onChange(async (v) => {
            s.quality = v;
            await this.plugin.persistSettings();
          })
      );
    new Setting(containerEl)
      .setName("Pictures already in the vault")
      .setDesc(
        "Right-click a picture, a folder or several files → “Make pictures smaller”. Notes linking to them are " +
          "updated."
      );
  }
}
