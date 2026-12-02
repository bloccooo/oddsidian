import type { TAbstractFile, View } from "obsidian";
import type ExplorerPlugin from "../main";

/** Private bits of Obsidian's file explorer view (guarded). */
interface ExplorerViewPrivate extends View {
  startRenameFile?: (file: TAbstractFile) => Promise<void>;
}

const ROW = ".nav-file-title[data-path], .nav-folder-title[data-path]";

/**
 * Enter renames the file or folder you just clicked in the file list, like Finder.
 *
 * Obsidian already renames on Enter (macOS) / F2, but only for the row focused with the
 * arrow keys: a plain click clears that focus, and opening a note moves focus to its editor.
 * So we remember the clicked row until you click elsewhere or press another key; an Enter
 * right after the click renames it (even if the note's editor took the focus).
 */
export class EnterToRename {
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
    if (view && typeof view.startRenameFile === "function" && file && file.path !== "/") this.armed = { view, file };
  }

  private onKeyDown(e: KeyboardEvent) {
    const armed = this.armed;
    this.armed = null;
    if (!armed || e.key !== "Enter" || e.isComposing) return;
    if (e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
    // A text box you clicked on purpose (search, a rename already going on…) keeps its Enter.
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("input, textarea") || target?.closest?.(".is-being-renamed")) return;
    if (!this.plugin.app.vault.getAbstractFileByPath(armed.file.path)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    void armed.view.startRenameFile?.(armed.file);
  }
}
