import type { App, WorkspaceLeaf } from "obsidian";
import { singleLeaf } from "@oddsidian/shared/obsidian";
import { INFO_VIEW_TYPE } from "./view";

/**
 * Keeps the File info tab in the right sidebar. It's only shown when asked for (its tab, the
 * Show file info command, ⌘I): opening a file never switches the sidebar to it.
 */
export class InfoSidebar {
  constructor(private readonly app: App) {}

  /** Makes sure the tab exists (once) in the right sidebar, without switching to it. */
  ensureLeaf(): Promise<WorkspaceLeaf | null> {
    return singleLeaf(this.app, INFO_VIEW_TYPE);
  }

  async reveal() {
    const leaf = await this.ensureLeaf();
    if (leaf) await this.app.workspace.revealLeaf(leaf);
  }
}
