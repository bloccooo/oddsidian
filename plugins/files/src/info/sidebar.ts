import type { App, TFile, WorkspaceLeaf } from "obsidian";
import { singleLeaf } from "@oddsidian/shared/obsidian";
import { isDocument } from "./format";
import { INFO_VIEW_TYPE } from "./view";

/** Private bits of the sidebar tab group (not public API; guarded, falls back to revealLeaf). */
interface TabGroup {
  children?: WorkspaceLeaf[];
  currentTab?: number;
  selectTab?: (leaf: WorkspaceLeaf) => void;
}

/**
 * Keeps the File info tab in the right sidebar, and switches to it when a non-note file opens
 * (only if the sidebar is already open), putting the previous tab back on return to a note.
 */
export class InfoSidebar {
  /** The sidebar tab that was showing before we switched to File info automatically. */
  private restore: WorkspaceLeaf | null = null;

  constructor(
    private readonly app: App,
    private readonly autoShow: () => boolean
  ) {}

  private leaf(): WorkspaceLeaf | null {
    return this.app.workspace.getLeavesOfType(INFO_VIEW_TYPE)[0] ?? null;
  }

  /** Makes sure the tab exists (once) in the right sidebar, without switching to it. */
  ensureLeaf(): Promise<WorkspaceLeaf | null> {
    return singleLeaf(this.app, INFO_VIEW_TYPE);
  }

  async reveal(force: boolean) {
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

  onFileOpen(file: TFile) {
    if (!this.autoShow()) return;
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
