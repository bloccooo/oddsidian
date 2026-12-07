import { settingsFootnote, settingsHowItWorks, settingsIntro } from "@oddsidian/shared/obsidian";
import { type App, Notice, Plugin, PluginSettingTab } from "obsidian";
import { SketchModal } from "./editor/modal";
import { EditButtons } from "./note/edit";
import { currentTarget, insertPicture, type Target } from "./note/insert";
import { fileName } from "./note/text";
import { ScanModal } from "./scan/modal";
import { writeSketch } from "./sketch/file";
import { emptySketch } from "./sketch/model";

export default class SketchPlugin extends Plugin {
  override async onload() {
    this.addSettingTab(new SketchSettingTab(this.app, this));
    new EditButtons(this).load();
    this.addCommand({ id: "new-sketch", name: "New sketch", icon: "pen-tool", callback: () => this.oddNewSketch() });
    this.addCommand({ id: "scan-paper", name: "Scan paper", icon: "scan-line", callback: () => this.oddScanPaper() });
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu) => {
        menu.addItem((i) =>
          i
            .setTitle("New sketch")
            .setIcon("pen-tool")
            .onClick(() => this.oddNewSketch())
        );
        menu.addItem((i) =>
          i
            .setTitle("Scan paper")
            .setIcon("scan-line")
            .onClick(() => this.oddScanPaper())
        );
      })
    );
  }

  private target(): Target | null {
    const target = currentTarget(this.app);
    if (!target) new Notice("Open a note first.");
    return target;
  }

  /** Public, for Odd Edits' / menu too. */
  oddNewSketch() {
    const target = this.target();
    if (!target) return;
    new SketchModal(this.app, {
      sketch: emptySketch(),
      action: "Insert",
      save: (sketch) => insertPicture(this.app, target, fileName("Sketch", "svg", new Date()), writeSketch(sketch))
    }).open();
  }

  /** Public, for Odd Edits' / menu too. */
  oddScanPaper() {
    const target = this.target();
    if (!target) return;
    new ScanModal(this.app, (webp) =>
      insertPicture(this.app, target, fileName("Scan", "webp", new Date()), webp)
    ).open();
  }
}

class SketchSettingTab extends PluginSettingTab {
  override icon = "pen-tool";

  constructor(app: App, plugin: SketchPlugin) {
    super(app, plugin);
  }

  override display() {
    const { containerEl: el } = this;
    el.empty();
    settingsIntro(el, "Odd Sketch", "Lets you put an idea in a note quickly, by drawing it or scanning it from paper.");
    settingsHowItWorks(el, [
      [
        "New sketch",
        "Right-click in a note → New sketch, or type / and pick Sketch. Draw, then Insert (⌘Enter, Ctrl+Enter)."
      ],
      [
        "Edit a sketch",
        "Hover a sketch in a note and click the pencil in its top-left corner. A sketch's own tab has the same button."
      ],
      [
        "Scan paper",
        "Right-click in a note → Scan paper. Capture, drag the four corners onto your sheet, then adjust the black, " +
          "middle and white handles. The photo itself isn't kept."
      ]
    ]);
    settingsFootnote(el, "The / menu needs Odd Edits. On a Mac, an iPhone used as the camera gives sharper scans.");
  }
}
