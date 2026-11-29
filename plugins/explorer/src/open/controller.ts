import { FileSystemAdapter, Keymap, type PaneType, Platform, TFile } from "obsidian";
import { openWithDefaultApp } from "@oddsidian/shared/obsidian";
import type ExplorerPlugin from "../main";
import { TEXT_SNIFF_MAX_SIZE, doubleClickOpensDefaultApp, looksLikeText } from "./rules";
import { OTHER_FILE_VIEW_TYPE, OtherFileView } from "./view";

/** Obsidian's private view registry (guarded). */
interface ViewRegistry {
  getTypeByExtension?: (ext: string) => string | undefined;
  typeByExtension?: Record<string, string>;
  viewByType?: Record<string, unknown>;
}

const CODE_VIEW_TYPE = "odd-code";

/**
 * Clicks in the file list:
 * - single click always stays in Obsidian. Files Obsidian has no view for (dot-files,
 *   psd, zip…) open as text if they are text, otherwise in a small placeholder page,
 *   instead of jumping to another app;
 * - double-click opens pictures, videos, spreadsheets, unknown files… in their default app.
 */
export class ClickToOpen {
  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    if (!Platform.isDesktopApp) return;
    this.plugin.registerView(OTHER_FILE_VIEW_TYPE, (leaf) => new OtherFileView(leaf));

    this.plugin.registerDomEvent(
      document,
      "click",
      (e) => {
        if (e.button !== 0 || e.altKey || e.shiftKey) return;
        const file = this.fileAt(e);
        if (!file || this.viewTypeFor(file)) return;
        // No Obsidian view for this file: Obsidian would hand it to another app. Stay here.
        e.preventDefault();
        e.stopImmediatePropagation();
        void this.openInside(file, Keymap.isModEvent(e));
      },
      true
    );

    this.plugin.registerDomEvent(document, "dblclick", (e) => {
      const file = this.fileAt(e);
      if (!file || !doubleClickOpensDefaultApp(file.extension, this.viewTypeFor(file))) return;
      e.preventDefault();
      openWithDefaultApp(this.plugin.app, file.path);
    });
  }

  /** The file whose row in the file list was clicked. `data-path` is private DOM; fails silently. */
  private fileAt(e: MouseEvent): TFile | null {
    const target = e.target as HTMLElement | null;
    if (!target?.closest?.('.workspace-leaf-content[data-type="file-explorer"]')) return null;
    const row = target.closest(".nav-file-title[data-path]");
    if (!row || target.closest("input, [contenteditable=true]")) return null;
    const file = this.plugin.app.vault.getAbstractFileByPath(row.getAttribute("data-path") ?? "");
    return file instanceof TFile ? file : null;
  }

  private registry(): ViewRegistry | null {
    return (this.plugin.app as unknown as { viewRegistry?: ViewRegistry }).viewRegistry ?? null;
  }

  /** Obsidian's view for this file type, or null if it would open it in another app. */
  viewTypeFor(file: TFile): string | null {
    const reg = this.registry();
    if (!reg) return "unknown"; // can't tell: leave Obsidian's behaviour alone
    const ext = file.extension.toLowerCase();
    const type = reg.getTypeByExtension?.(ext) ?? reg.typeByExtension?.[ext];
    return type ?? null;
  }

  private async openInside(file: TFile, newTab: boolean | PaneType) {
    const { app } = this.plugin;
    const hasCode = !!this.registry()?.viewByType?.[CODE_VIEW_TYPE];
    const type = hasCode && (await this.isText(file)) ? CODE_VIEW_TYPE : OTHER_FILE_VIEW_TYPE;
    const leaf = app.workspace.getLeaf(newTab);
    await leaf.setViewState({ type, active: true, state: { file: file.path } });
  }

  private async isText(file: TFile): Promise<boolean> {
    if (file.stat.size > TEXT_SNIFF_MAX_SIZE) return false;
    const adapter = this.plugin.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) return false;
    try {
      const fs = require("node:fs") as typeof import("node:fs");
      const handle = await fs.promises.open(adapter.getFullPath(file.path), "r");
      try {
        const buf = new Uint8Array(4096);
        const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
        return looksLikeText(buf.subarray(0, bytesRead));
      } finally {
        await handle.close();
      }
    } catch {
      return false;
    }
  }
}
