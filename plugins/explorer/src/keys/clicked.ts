import type { TAbstractFile, View } from "obsidian";
import type ExplorerPlugin from "../main";

/** Private bits of Obsidian's file explorer view (guarded). */
export interface ExplorerViewPrivate extends View {
  startRenameFile?: (file: TAbstractFile) => Promise<void>;
}

const ROW = ".nav-file-title[data-path], .nav-folder-title[data-path]";

/**
 * The file or folder you just clicked in the file list, for keyboard shortcuts.
 *
 * Clicking a note or picture moves the keyboard focus to it (the note's editor), so ⌘C, ⌘V…
 * would act on its text instead of the file. We remember the clicked row until you click
 * anywhere else, switch app, or `clear()` it (a key that isn't a file shortcut, e.g. typing).
 */
export class ClickedRow {
  private armed: { view: ExplorerViewPrivate; path: string } | null = null;
  private readonly listeners: ((armed: boolean) => void)[] = [];

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    this.plugin.registerDomEvent(document, "pointerdown", (e) => this.onPointerDown(e), true);
    this.plugin.registerDomEvent(window, "blur", () => this.clear());
  }

  /** The clicked file or folder, if it still exists. */
  get(): { view: ExplorerViewPrivate; file: TAbstractFile } | null {
    if (!this.armed) return null;
    const file = this.plugin.app.vault.getAbstractFileByPath(this.armed.path);
    if (!file) return null;
    return { view: this.armed.view, file };
  }

  clear() {
    this.set(null);
  }

  /** Called when a row starts or stops being remembered. */
  onChange(fn: (armed: boolean) => void) {
    this.listeners.push(fn);
  }

  private set(armed: { view: ExplorerViewPrivate; path: string } | null) {
    const was = !!this.armed;
    this.armed = armed;
    if (was !== !!armed) for (const fn of this.listeners) fn(!!armed);
  }

  private onPointerDown(e: PointerEvent) {
    this.set(null);
    if (e.button !== 0 || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return;
    const target = e.target as HTMLElement | null;
    const row = target?.closest?.(ROW);
    if (!row || target?.closest("input, textarea, [contenteditable=true]")) return;
    const view = this.plugin.app.workspace
      .getLeavesOfType("file-explorer")
      .map((l) => l.view as ExplorerViewPrivate)
      .find((v) => v.containerEl.contains(row));
    const path = row.getAttribute("data-path") ?? "";
    if (view && path && path !== "/" && this.plugin.app.vault.getAbstractFileByPath(path)) {
      this.set({ view, path });
    }
  }
}

/** A text box you clicked on purpose (search, a rename already going on…) keeps its keys. */
export function isTextBox(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!(el?.closest?.("input, textarea") || el?.closest?.(".is-being-renamed"));
}
