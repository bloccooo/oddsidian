import { type Plugin, TFile } from "obsidian";
import { assetSummary, isAsset } from "./format";
import type { AssetMeasurer } from "./measure";

/**
 * Status bar item (bottom right, next to word count and sync) for the open asset file: picture
 * size, length and file size (just the file size for 3D models). Hidden for notes, canvases, tables, code…
 */
export class AssetStatusBar {
  private readonly el: HTMLElement;
  /** Bumped on every update, so a slow measure never lands on the wrong file. */
  private generation = 0;

  constructor(
    private readonly plugin: Plugin,
    private readonly measurer: AssetMeasurer
  ) {
    this.el = plugin.addStatusBarItem();
    this.el.addClass("odd-files-asset-status");
    this.el.hide();
  }

  load() {
    const { app } = this.plugin;
    const update = () => this.update();
    this.plugin.registerEvent(app.workspace.on("file-open", update));
    this.plugin.registerEvent(app.workspace.on("active-leaf-change", update));
    this.plugin.registerEvent(
      app.vault.on("modify", (f) => {
        if (f === app.workspace.getActiveFile()) update();
      })
    );
    app.workspace.onLayoutReady(update);
  }

  private update() {
    const gen = ++this.generation;
    const file = this.plugin.app.workspace.getActiveFile();
    if (!(file instanceof TFile) || !isAsset(file.extension)) {
      this.el.hide();
      return;
    }
    this.el.setText(assetSummary({}, file.stat.size));
    this.el.show();
    void this.measurer.measure(file).then((m) => {
      if (gen === this.generation) this.el.setText(assetSummary(m, file.stat.size));
    });
  }
}
