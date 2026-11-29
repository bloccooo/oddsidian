import { type App, Plugin, PluginSettingTab, Setting, type TFile, type WorkspaceLeaf } from "obsidian";
import { isDocument } from "./format";
import { FileInfoView, INFO_VIEW_TYPE } from "./view";

interface FileInfoSettings {
  /** Opening a non-note file switches the right sidebar to the File info tab. */
  autoShow: boolean;
}

const DEFAULT_SETTINGS: FileInfoSettings = { autoShow: true };

/** Private bits of the sidebar tab group (not public API; guarded, falls back to revealLeaf). */
interface TabGroup {
  children?: WorkspaceLeaf[];
  currentTab?: number;
  selectTab?: (leaf: WorkspaceLeaf) => void;
}

export default class FileInfoPlugin extends Plugin {
  override settings: FileInfoSettings = DEFAULT_SETTINGS;
  /** The sidebar tab that was showing before we switched to File info automatically. */
  private restore: WorkspaceLeaf | null = null;

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<FileInfoSettings> | null) };
    this.registerView(INFO_VIEW_TYPE, (leaf) => new FileInfoView(leaf));
    this.addSettingTab(new FileInfoSettingTab(this.app, this));
    this.addCommand({ id: "show", name: "Show file info", callback: () => void this.reveal(true) });

    this.app.workspace.onLayoutReady(() => {
      void this.ensureLeaf();
      this.registerEvent(this.app.workspace.on("file-open", (f) => f && this.onFileOpen(f)));
    });
  }

  async persistSettings() {
    await this.saveData(this.settings);
  }

  private leaf(): WorkspaceLeaf | null {
    return this.app.workspace.getLeavesOfType(INFO_VIEW_TYPE)[0] ?? null;
  }

  /** Makes sure the tab exists in the right sidebar, without switching to it. */
  private async ensureLeaf(): Promise<WorkspaceLeaf | null> {
    const existing = this.leaf();
    if (existing) return existing;
    const leaf = this.app.workspace.getRightLeaf(false);
    await leaf?.setViewState({ type: INFO_VIEW_TYPE, active: false });
    return leaf;
  }

  private async reveal(force: boolean) {
    const leaf = await this.ensureLeaf();
    if (!leaf) return;
    if (force) {
      await this.app.workspace.revealLeaf(leaf);
      return;
    }
    const group = leaf.parent as unknown as TabGroup;
    const current = group.children?.[group.currentTab ?? -1];
    if (current === leaf) return;
    this.restore = current ?? null;
    if (typeof group.selectTab === "function") group.selectTab(leaf);
    else await this.app.workspace.revealLeaf(leaf);
  }

  private onFileOpen(file: TFile) {
    if (!this.settings.autoShow) return;
    // Only when the sidebar is already open: never pop it open by itself.
    if (this.app.workspace.rightSplit.collapsed) return;
    if (!isDocument(file.extension)) {
      void this.reveal(false);
      return;
    }
    // Back to a note: put back the tab that was showing before (outline, backlinks…).
    const restore = this.restore;
    this.restore = null;
    const leaf = this.leaf();
    if (!restore || !leaf) return;
    const group = leaf.parent as unknown as TabGroup;
    const showingInfo = group.children?.[group.currentTab ?? -1] === leaf;
    if (showingInfo && group.children?.includes(restore) && typeof group.selectTab === "function") {
      group.selectTab(restore);
    }
  }
}

class FileInfoSettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: FileInfoPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("Show file info automatically")
      .setDesc(
        "When you open an image, video or other non-note file and the right sidebar is open, switch it to the " +
          "File info tab. Going back to a note puts the previous tab back. Shared with the team."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.autoShow).onChange(async (v) => {
          this.plugin.settings.autoShow = v;
          await this.plugin.persistSettings();
        })
      );
  }
}
