import { FileView, TFile, type WorkspaceLeaf, debounce, setIcon } from "obsidian";
import type { Backdrops } from "../backdrop";
import type { AssetMeasurer } from "../info/measure";
import { MODEL_EXTENSIONS } from "./formats";
import { loadModel } from "./load";
import { type ModelStats, ModelViewer } from "./viewer";

export const MODEL_VIEW_TYPE = "odd-model";

/** 3D models (glb, gltf, fbx, obj, stl, dae): drag to turn, scroll to zoom, right-drag to move. */
export class ModelView extends FileView {
  private stage: HTMLElement | null = null;
  private footer: HTMLElement | null = null;
  private viewer: ModelViewer | null = null;
  private playAction: HTMLElement | null = null;
  /** Bumped on every load, so a slow load that's been replaced is dropped. */
  private loadId = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly backdrops: Backdrops,
    private readonly measurer: AssetMeasurer
  ) {
    super(leaf);
  }

  override getViewType() {
    return MODEL_VIEW_TYPE;
  }

  override getIcon() {
    return "box";
  }

  override getDisplayText() {
    return this.file?.name ?? "3D model";
  }

  override canAcceptExtension(extension: string) {
    return MODEL_EXTENSIONS.includes(extension.toLowerCase());
  }

  override async onOpen() {
    this.contentEl.addClass("odd-model-view");
    this.stage = this.contentEl.createDiv({ cls: "odd-model-stage" });
    this.footer = this.contentEl.createDiv({ cls: "odd-model-footer" });
    this.backdrops.attach(this, this.stage);
    this.addAction("rotate-ccw", "Back to the starting view", () => this.viewer?.resetView());
    // Saving the file (in another app) reloads the model.
    const reload = debounce(() => void this.showFile(), 500, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) reload();
      })
    );
  }

  override async onClose() {
    this.backdrops.detach(this);
    this.loadId++;
    this.viewer?.dispose();
    this.viewer = null;
  }

  override async onLoadFile(file: TFile) {
    await super.onLoadFile(file);
    await this.showFile();
  }

  override async onUnloadFile(file: TFile) {
    this.loadId++;
    this.viewer?.clear();
    this.setPlayAction(false);
    this.footer?.empty();
    await super.onUnloadFile(file);
  }

  private async showFile() {
    const file = this.file;
    const stage = this.stage;
    if (!file || !stage) return;
    const id = ++this.loadId;
    this.setMessage("Loading…");
    try {
      const data = await this.app.vault.readBinary(file);
      const folder = file.parent?.path ?? "";
      const model = await loadModel({
        extension: file.extension.toLowerCase(),
        folder: folder === "/" ? "" : folder,
        data,
        exists: (path) => this.app.vault.getAbstractFileByPath(path) instanceof TFile,
        readText: (path) => this.app.vault.adapter.read(path),
        url: (path) => {
          const f = this.app.vault.getAbstractFileByPath(path);
          return f instanceof TFile ? this.app.vault.getResourcePath(f) : path;
        }
      });
      if (id !== this.loadId) return;
      this.viewer ??= new ModelViewer(stage);
      const stats = this.viewer.show(model.object, model.animations);
      this.setMessage(null);
      this.setPlayAction(this.viewer.hasAnimation);
      this.showStats(stats);
      this.measurer.reportModel(file, stats);
    } catch (e) {
      if (id !== this.loadId) return;
      this.viewer?.clear();
      this.setPlayAction(false);
      this.footer?.empty();
      const reason = e instanceof Error ? e.message : String(e);
      this.setMessage(
        /webgl/i.test(reason)
          ? "3D files can't be shown on this device (no WebGL)."
          : `This 3D file can't be shown: ${reason}`
      );
    }
  }

  private setMessage(text: string | null) {
    this.stage?.querySelector(".odd-model-message")?.remove();
    if (text) this.stage?.createDiv({ cls: "odd-model-message", text });
  }

  private setPlayAction(show: boolean) {
    if (!show) {
      this.playAction?.remove();
      this.playAction = null;
      return;
    }
    if (!this.playAction) {
      this.playAction = this.addAction("pause", "Pause the animation", () => {
        const viewer = this.viewer;
        if (!viewer || !this.playAction) return;
        viewer.setPlaying(!viewer.isPlaying);
        this.updatePlayAction();
      });
    }
    this.updatePlayAction();
  }

  private updatePlayAction() {
    const el = this.playAction;
    if (!el) return;
    const playing = this.viewer?.isPlaying ?? false;
    setIcon(el, playing ? "pause" : "play");
    el.setAttr("aria-label", playing ? "Pause the animation" : "Play the animation");
  }

  private showStats(stats: ModelStats) {
    const footer = this.footer;
    if (!footer) return;
    footer.empty();
    const parts = [
      `${stats.vertices.toLocaleString()} vertices`,
      `${stats.triangles.toLocaleString()} triangles`,
      stats.meshes === 1 ? "1 part" : `${stats.meshes.toLocaleString()} parts`
    ];
    if (stats.animations > 0) parts.push(stats.animations === 1 ? "1 animation" : `${stats.animations} animations`);
    footer.createSpan({ text: parts.join(" · ") });
    footer.createSpan({ cls: "odd-model-hint", text: "Drag to turn · scroll to zoom · right-drag to move" });
  }
}
