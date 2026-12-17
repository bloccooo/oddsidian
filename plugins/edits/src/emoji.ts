// The "/emoji" block: opens the computer's own emoji picker (macOS, Windows), which types the
// chosen emoji at the cursor. Electron's `app.showEmojiPanel`, reached through Obsidian's
// `electron.remote` (guarded: missing on phones and tablets, and Linux has no panel).
import type { Editor } from "obsidian";

/** Obsidian's desktop app provides it (no Node types in this package). */
declare const require: (id: string) => unknown;

interface ElectronApp {
  isEmojiPanelSupported?(): boolean;
  showEmojiPanel?(): void;
}

function electronApp(): ElectronApp | null {
  try {
    return (require("electron") as { remote?: { app?: ElectronApp } }).remote?.app ?? null;
  } catch {
    return null;
  }
}

/** Whether this device has a picker we can open (the / menu hides the item otherwise). */
export function emojiPanelAvailable(): boolean {
  const app = electronApp();
  return typeof app?.showEmojiPanel === "function" && (app.isEmojiPanelSupported?.() ?? true);
}

/** Opens the picker at the editor's cursor. */
export function openEmojiPanel(editor: Editor) {
  editor.focus();
  // Wait for the / menu to close, so the picker opens at the cursor and types into the note.
  window.setTimeout(() => electronApp()?.showEmojiPanel?.(), 50);
}
