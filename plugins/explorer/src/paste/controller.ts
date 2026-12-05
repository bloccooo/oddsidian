import { FileSystemAdapter, Notice, Platform, TFile, TFolder, type TAbstractFile, type View } from "obsidian";
import { announceFilesAdded, isTabMenu } from "@oddsidian/shared/obsidian";
import type ExplorerPlugin from "../main";
import { type ClipboardLike, readClipboardPaths } from "./clipboard";
import { isInside, pastedImageName, uniqueName } from "./names";

interface ElectronClipboard extends ClipboardLike {
  readImage(): { isEmpty(): boolean; toPNG(): Uint8Array };
}

/** Private bits of the file explorer used to find the selected folder (guarded). */
interface ExplorerViewPrivate extends View {
  tree?: { focusedItem?: { file?: TAbstractFile } | null };
  activeDom?: { file?: TAbstractFile } | null;
}

/**
 * Paste files copied in Finder / Explorer into a vault folder: ⌘V / Ctrl+V while the file
 * list has focus, or right-click a folder → "Paste files here". A copied picture (e.g. a
 * screenshot) is saved as a PNG.
 */
export class PasteFiles {
  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    if (!Platform.isDesktopApp || !(this.plugin.app.vault.adapter instanceof FileSystemAdapter)) return;
    const { app } = this.plugin;

    this.plugin.registerEvent(
      app.workspace.on("file-menu", (menu, file, source) => {
        if (isTabMenu(source)) return;
        const folder = file instanceof TFolder ? file : file.parent;
        if (!folder || !this.hasSomethingToPaste()) return;
        menu.addItem((item) =>
          item
            .setTitle("Paste files here")
            .setIcon("clipboard-paste")
            .setSection("action")
            .onClick(() => void this.pasteInto(folder))
        );
      })
    );

    this.plugin.registerDomEvent(document, "pointerdown", (e) => (this.lastClicked = e.target as HTMLElement), true);
    // Windows / Linux: ⌘V / Ctrl+V reaches the page as a key press.
    this.plugin.registerDomEvent(
      document,
      "keydown",
      (e) => {
        if (e.key.toLowerCase() !== "v" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
        if (this.tryPaste(e.target as HTMLElement | null)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
    // macOS: the Edit menu catches ⌘V before the page sees the key, then sends a "paste"
    // event to whatever has focus (the file list, when it's selected).
    this.plugin.registerDomEvent(
      document,
      "paste",
      (e) => {
        let target = e.target as HTMLElement | null;
        // Nothing focused (the event lands on the page body): use where you last clicked.
        if (!target || target === document.body) target = this.lastClicked;
        if (this.tryPaste(target)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
  }

  private lastPaste = 0;
  /** A paste is being copied: further pastes wait (a second ⌘V would copy everything again as “name 2”). */
  private pasting = false;
  private lastClicked: HTMLElement | null = null;

  /** Pastes if `target` is in the file list (not a text box) and there's something to paste. */
  private tryPaste(target: HTMLElement | null): boolean {
    const explorerEl = target?.closest?.('.workspace-leaf-content[data-type="file-explorer"]');
    if (!explorerEl || target?.closest("input, textarea, [contenteditable=true]")) return false;
    if (!this.hasSomethingToPaste()) return false;
    // A key press and the paste event it causes are one paste.
    if (Date.now() - this.lastPaste < 500) return true;
    this.lastPaste = Date.now();
    void this.pasteInto(this.selectedFolder(explorerEl as HTMLElement, target));
    return true;
  }

  private clipboard(): ElectronClipboard | null {
    try {
      return (require("electron") as { clipboard: ElectronClipboard }).clipboard;
    } catch {
      return null;
    }
  }

  private platform(): string {
    return Platform.isMacOS ? "darwin" : Platform.isWin ? "win32" : "linux";
  }

  private hasSomethingToPaste(): boolean {
    const clip = this.clipboard();
    if (!clip) return false;
    return readClipboardPaths(clip, this.platform()).length > 0 || !clip.readImage().isEmpty();
  }

  /** The folder selected in the file list, else the open file's folder, else the vault root. */
  private selectedFolder(explorerEl: HTMLElement, target: HTMLElement | null): TFolder {
    const { app } = this.plugin;
    const toFolder = (f: TAbstractFile | null | undefined): TFolder | null =>
      f instanceof TFolder ? f : f instanceof TFile ? f.parent : null;

    const view = app.workspace
      .getLeavesOfType("file-explorer")
      .map((l) => l.view as ExplorerViewPrivate)
      .find((v) => v.containerEl.contains(explorerEl));
    const fromTree = toFolder(view?.tree?.focusedItem?.file) ?? toFolder(view?.activeDom?.file);
    if (fromTree) return fromTree;
    const pathEl = target?.closest?.("[data-path]");
    const fromDom = toFolder(pathEl ? app.vault.getAbstractFileByPath(pathEl.getAttribute("data-path") ?? "") : null);
    return fromDom ?? toFolder(app.workspace.getActiveFile()) ?? app.vault.getRoot();
  }

  async pasteInto(folder: TFolder) {
    if (this.pasting) {
      new Notice("Still pasting the previous items…");
      return;
    }
    const clip = this.clipboard();
    if (!clip) return;
    this.pasting = true;
    try {
      await this.copyClipboard(clip, folder);
    } finally {
      this.pasting = false;
    }
  }

  private async copyClipboard(clip: ElectronClipboard, folder: TFolder) {
    const { app } = this.plugin;
    const adapter = app.vault.adapter as FileSystemAdapter;
    const fs = require("node:fs") as typeof import("node:fs");
    const path = require("node:path") as typeof import("node:path");
    const destDir = path.join(adapter.getBasePath(), folder.isRoot() ? "" : folder.path);
    const where = folder.isRoot() ? "the vault" : `“${folder.name}”`;
    const taken = (name: string) => fs.existsSync(path.join(destDir, name));
    const vaultPath = (name: string) => (folder.isRoot() ? name : `${folder.path}/${name}`);

    const sources = readClipboardPaths(clip, this.platform());
    if (sources.length === 0) {
      const image = clip.readImage();
      if (image.isEmpty()) return;
      const name = uniqueName(pastedImageName(new Date()), taken);
      try {
        await fs.promises.writeFile(path.join(destDir, name), image.toPNG(), { flag: "wx" });
      } catch (e) {
        console.error("[odd-explorer] pasting a picture failed", e);
        new Notice(`Couldn't paste the picture into ${where}. Check that the folder still exists, then try again.`);
        return;
      }
      announceFilesAdded(app, [vaultPath(name)]);
      new Notice(`Pasted the picture into ${where} as “${name}”.`);
      return;
    }

    // Big folders can take a while: say so right away (hidden at the end).
    const progress = new Notice(
      `Pasting ${sources.length === 1 ? "1 item" : `${sources.length} items`} into ${where}…`,
      0
    );
    const added: string[] = [];
    const skipped: string[] = [];
    let failed = 0;
    for (const src of sources) {
      const base = path.basename(src);
      if (isInside(destDir, src, path.sep)) {
        skipped.push(`${base} (can't go inside itself)`);
        continue;
      }
      let st: import("node:fs").Stats;
      try {
        st = await fs.promises.stat(src);
      } catch {
        skipped.push(`${base} (not found)`);
        continue;
      }
      const name = uniqueName(base, taken);
      const dest = path.join(destDir, name);
      try {
        if (st.isDirectory()) await fs.promises.cp(src, dest, { recursive: true, errorOnExist: true, force: false });
        else await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
        added.push(vaultPath(name));
      } catch (e) {
        console.error(`[odd-explorer] pasting ${src} failed`, e);
        failed++;
        // A folder may be partly copied: it's kept (nothing is deleted), and named so it can be checked.
        skipped.push(taken(name) ? `${base} (only partly copied, as “${name}”)` : `${base} (couldn't be copied)`);
      }
    }
    progress.hide();
    if (added.length) announceFilesAdded(app, added);
    const what = added.length === 1 ? "1 item" : `${added.length} items`;
    let text = added.length ? `Pasted ${what} into ${where}.` : "Nothing was pasted.";
    if (skipped.length) text += ` Skipped: ${skipped.join(", ")}.`;
    if (failed) text += " A file may be open in another app, or the disk may be full.";
    new Notice(text, failed ? 0 : undefined);
  }
}
