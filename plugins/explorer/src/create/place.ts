import { type FileManager, TFile, TFolder } from "obsidian";
import type ExplorerPlugin from "../main";

type GetNewFileParent = FileManager["getNewFileParent"];

/**
 * Where new files go: next to what you last clicked in the file list or last opened (a folder
 * → inside it; a file → in its folder). Used by the New… menu, and by Obsidian's own New note /
 * New folder buttons: for that one click, Obsidian's "where do new files go" answer is swapped
 * for ours (private DOM + a short-lived patch; if Obsidian changes, its own setting applies).
 */
export class CurrentPlace {
  private lastPath: string | null = null;
  private forButton = false;
  private original: GetNewFileParent | null = null;

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.plugin.registerEvent(app.workspace.on("file-open", (f) => f && (this.lastPath = f.path)));
    this.plugin.registerEvent(app.vault.on("rename", (f, old) => old === this.lastPath && (this.lastPath = f.path)));
    this.plugin.registerDomEvent(
      document,
      "pointerdown",
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target?.closest?.('.workspace-leaf-content[data-type="file-explorer"]')) return;
        const item = target.closest(".nav-file-title, .nav-folder-title");
        const path = item?.getAttribute("data-path");
        if (path) this.lastPath = path;
        else if (isNewNoteOrFolderButton(target)) this.armForButton();
      },
      true
    );
    this.patch();
  }

  unload() {
    if (this.original) this.plugin.app.fileManager.getNewFileParent = this.original;
    this.original = null;
  }

  folder(): TFolder {
    const { app } = this.plugin;
    const toFolder = (f: unknown): TFolder | null => (f instanceof TFolder ? f : f instanceof TFile ? f.parent : null);
    const last = this.lastPath ? app.vault.getAbstractFileByPath(this.lastPath) : null;
    return toFolder(last) ?? toFolder(app.workspace.getActiveFile()) ?? app.vault.getRoot();
  }

  private armForButton() {
    this.forButton = true;
    window.setTimeout(() => (this.forButton = false), 1500);
  }

  private patch() {
    const fm = this.plugin.app.fileManager;
    if (typeof fm.getNewFileParent !== "function") return;
    const original = fm.getNewFileParent;
    this.original = original;
    fm.getNewFileParent = (sourcePath: string, newFilePath?: string) => {
      if (this.forButton) {
        this.forButton = false;
        return this.folder();
      }
      return original.call(fm, sourcePath, newFilePath);
    };
  }
}

/**
 * Obsidian's New note / New folder buttons: by English label, else the first two of Obsidian's
 * own buttons (New note, New folder, Sort, Auto-reveal, Collapse).
 */
function isNewNoteOrFolderButton(target: HTMLElement): boolean {
  const button = target.closest<HTMLElement>(".nav-action-button");
  const bar = button?.closest(".nav-buttons-container");
  if (!button || !bar) return false;
  const label = button.getAttribute("aria-label");
  if (label === "New note" || label === "New folder") return true;
  const own = Array.from(bar.querySelectorAll<HTMLElement>(".nav-action-button")).filter(
    (b) => !Array.from(b.classList).some((c) => c.startsWith("odd-"))
  );
  return own.length >= 4 && (own[0] === button || own[1] === button);
}
