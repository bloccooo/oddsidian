import { Notice, Scope, type TAbstractFile } from "obsidian";
import type ExplorerPlugin from "../main";
import { uniqueName } from "../paste/names";
import type { PasteFiles } from "../paste/controller";
import { type ClickedRow, type ExplorerViewPrivate, isTextBox } from "./clicked";
import { rowAction } from "./keys";

/**
 * Keys for the file or folder you just clicked in the file list, like Finder:
 * Enter renames it, ⌘⌫ (Delete on Windows/Linux) deletes it, ⌘D duplicates it, ⌘C copies it
 * (⌘V is in paste/controller).
 *
 * Obsidian has some of these keys too, but only for the row focused with the arrow keys: a plain
 * click clears that focus, opening a note moves focus to its editor, and folders never get it.
 * So `ClickedRow` remembers the clicked row, and the keys act on it even if the note's editor
 * took the focus. Copying and pasting keep it (⌘C then ⌘V); any other key forgets it.
 */
export class ClickedRowKeys {
  private lastCopy = 0;

  constructor(
    private readonly plugin: ExplorerPlugin,
    private readonly clicked: ClickedRow,
    private readonly paste: PasteFiles
  ) {}

  load() {
    this.plugin.registerDomEvent(document, "keydown", (e) => this.onKeyDown(e), true);
    this.loadHotkeyScope();
    // macOS: the Edit menu catches ⌘C before the page sees the key, then sends a "copy" event
    // to whatever has focus (often the editor of the note you just clicked).
    this.plugin.registerDomEvent(
      document,
      "copy",
      (e) => {
        const clicked = this.clicked.get();
        if (!clicked || isTextBox(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.copy(clicked.file);
      },
      true
    );
  }

  /**
   * ⌘D is also an Obsidian hotkey (Delete paragraph, or Odd Keys' Select the next match too),
   * which could act on the note's text first. A key scope on top of Obsidian's hotkeys, only
   * while a row is remembered, makes ⌘D duplicate the file; typing in the note again (or
   * clicking elsewhere) removes it, and ⌘D is the hotkey again.
   */
  private loadHotkeyScope() {
    const { app } = this.plugin;
    const scope = new Scope(app.scope);
    scope.register(["Mod"], "D", (e) => {
      const clicked = this.clicked.get();
      this.clicked.clear();
      if (!clicked || e.isComposing || isTextBox(e.target)) return true;
      void this.duplicate(clicked.view, clicked.file);
      return false;
    });
    this.clicked.onChange((armed) => (armed ? app.keymap.pushScope(scope) : app.keymap.popScope(scope)));
    this.plugin.register(() => app.keymap.popScope(scope));
  }

  private onKeyDown(e: KeyboardEvent) {
    // ⌘ / Ctrl on their own: the shortcut is still being pressed, stay ready.
    if (["Meta", "Control", "Shift", "Alt"].includes(e.key)) return;
    const action = rowAction(e);
    const clicked = this.clicked.get();
    // ⌘V is handled by the paste controller and ⌘D by the key scope: both need the clicked row.
    if (action === "paste" || action === "duplicate") return;
    if (action !== "copy") this.clicked.clear();
    if (!clicked || !action || e.isComposing || isTextBox(e.target)) return;
    const { view, file } = clicked;
    if (action === "rename" && typeof view.startRenameFile !== "function") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (action === "rename") void view.startRenameFile!(file);
    // Obsidian's own "Delete" flow: asks first (if that's on) and uses the trash setting.
    else if (action === "delete") void this.plugin.app.fileManager.promptForDeletion(file);
    else this.copy(file);
  }

  private copy(file: TAbstractFile) {
    // A key press and the copy event it may cause are one copy.
    if (Date.now() - this.lastCopy < 500) return;
    this.lastCopy = Date.now();
    this.paste.copyFiles([file]);
  }

  /** Makes "Name 2" next to it (a folder with everything inside), then lets you rename it. */
  private async duplicate(view: ExplorerViewPrivate, file: TAbstractFile) {
    const { vault } = this.plugin.app;
    const parent = file.parent && !file.parent.isRoot() ? `${file.parent.path}/` : "";
    const name = uniqueName(file.name, (n) => !!vault.getAbstractFileByPath(parent + n));
    let copy: TAbstractFile;
    try {
      copy = await vault.copy(file, parent + name);
    } catch (e) {
      console.error(`[odd-explorer] duplicating ${file.path} failed`, e);
      new Notice(`Couldn't duplicate “${file.name}”. The disk may be full, or “${name}” may already exist.`);
      return;
    }
    // The file list adds the new row right after; then rename it in place.
    window.setTimeout(() => {
      try {
        void view.startRenameFile?.(copy);
      } catch {
        // No rename then: the copy is there, with its "2" name.
      }
    }, 50);
  }
}
