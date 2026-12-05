import type { TAbstractFile, View } from "obsidian";
import type ExplorerPlugin from "../main";
import { rowAction } from "./keys";

/** Private bits of Obsidian's file explorer view (guarded). */
interface ExplorerViewPrivate extends View {
  startRenameFile?: (file: TAbstractFile) => Promise<void>;
}

const ROW = ".nav-file-title[data-path], .nav-folder-title[data-path]";

/**
 * Keys for the file or folder you just clicked in the file list, like Finder:
 * Enter renames it, ⌘⌫ (Delete on Windows/Linux) deletes it.
 *
 * Obsidian has these keys too, but only for the row focused with the arrow keys: a plain click
 * clears that focus, opening a note moves focus to its editor, and folders never get it. So we
 * remember the clicked row until you click elsewhere or press another key; the key right after
 * the click acts on it (even if the note's editor took the focus).
 */
export class ClickedRowKeys {
  private armed: { view: ExplorerViewPrivate; file: TAbstractFile } | null = null;

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    this.plugin.registerDomEvent(document, "pointerdown", (e) => this.onPointerDown(e), true);
    this.plugin.registerDomEvent(document, "keydown", (e) => this.onKeyDown(e), true);
    this.plugin.registerDomEvent(window, "blur", () => (this.armed = null));
  }

  private onPointerDown(e: PointerEvent) {
    this.armed = null;
    if (e.button !== 0 || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
    const target = e.target as HTMLElement | null;
    const row = target?.closest?.(ROW);
    if (!row || target?.closest("input, textarea, [contenteditable=true]")) return;
    const view = this.plugin.app.workspace
      .getLeavesOfType("file-explorer")
      .map((l) => l.view as ExplorerViewPrivate)
      .find((v) => v.containerEl.contains(row));
    const file = this.plugin.app.vault.getAbstractFileByPath(row.getAttribute("data-path") ?? "");
    if (view && file && file.path !== "/") this.armed = { view, file };
  }

  private onKeyDown(e: KeyboardEvent) {
    // ⌘ / Ctrl on their own: the shortcut is still being pressed, stay ready.
    if (["Meta", "Control", "Shift", "Alt"].includes(e.key)) return;
    const armed = this.armed;
    this.armed = null;
    if (!armed || e.isComposing) return;
    const action = rowAction(e);
    if (!action) return;
    // A text box you clicked on purpose (search, a rename already going on…) keeps its keys.
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("input, textarea") || target?.closest?.(".is-being-renamed")) return;
    const file = this.plugin.app.vault.getAbstractFileByPath(armed.file.path);
    if (!file) return;
    if (action === "rename") {
      if (typeof armed.view.startRenameFile !== "function") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void armed.view.startRenameFile(file);
    } else {
      e.preventDefault();
      e.stopImmediatePropagation();
      // Obsidian's own "Delete" flow: asks first (if that's on) and uses the trash setting.
      void this.plugin.app.fileManager.promptForDeletion(file);
    }
  }
}
