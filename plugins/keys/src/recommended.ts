// The recommended shortcuts: the keys most people know from VS Code, Finder and the like.
// Plain data, in the order shown in the settings tab, by section. A key with two meanings (⌘I,
// ⌘D) has a row in each section where it does something different.

import type { Binding, Hotkey } from "./hotkeys";

export const SELECT_NEXT_MATCH = "select-next-match";
export const COPY_LINE_UP = "copy-line-up";
export const COPY_LINE_DOWN = "copy-line-down";

/** Full command id of one of Odd Keys' own commands. */
const own = (id: string) => `odd-keys:${id}`;

const key = (key: string, ...modifiers: string[]): Hotkey => ({ modifiers, key });

/** Where a key works: anywhere, on the file you clicked / have open, or while typing. */
export type Section = "global" | "files" | "text";

export const SECTIONS: { id: Section; name: string; desc: string }[] = [
  { id: "global", name: "Global", desc: "Work anywhere." },
  {
    id: "files",
    name: "Files",
    desc: "On the file or folder you just clicked in the file list, or the file you have open."
  },
  { id: "text", name: "Text", desc: "While you type in a note, a canvas card or a code file." }
];

/** A shortcut Odd Keys can set for you (Apply). */
export interface Recommended {
  kind: "apply";
  section: Section;
  /** Very short: what pressing it does. */
  what: string;
  bindings: Binding[];
  /** Shown as "Needs …" when one of the commands doesn't exist (its plugin is off). */
  needs: string;
  /** Commands that keep the same key on purpose (each runs only where it makes sense). */
  shares?: string[];
}

/**
 * A key that works without Odd Keys (another Odd plugin or Obsidian itself handles it): listed for
 * the cheat sheet, nothing to apply.
 */
export interface AlwaysOn {
  kind: "always";
  section: Section;
  what: string;
  keys: { mac: string; other: string };
  /** The Odd plugin that handles it; none for Obsidian's own keys. */
  plugin?: { id: string; name: string };
}

export type Row = Recommended | AlwaysOn;

const EXPLORER = { id: "odd-explorer", name: "Odd Explorer" };

export const ROWS: Row[] = [
  // ---- Global
  {
    kind: "apply",
    section: "global",
    what: "Find a file by name",
    bindings: [
      { command: "switcher:open", hotkey: key("P", "Mod") },
      { command: "switcher:open", hotkey: key("O", "Mod") }
    ],
    needs: "the Quick switcher core plugin"
  },
  {
    kind: "apply",
    section: "global",
    what: "Run a command",
    bindings: [{ command: "command-palette:open", hotkey: key("P", "Mod", "Shift") }],
    needs: "the Command palette core plugin"
  },
  {
    kind: "apply",
    section: "global",
    what: "Search all files (starts with the selected text)",
    bindings: [{ command: "global-search:open", hotkey: key("F", "Mod", "Shift") }],
    needs: "the Search core plugin"
  },
  {
    kind: "apply",
    section: "global",
    what: "New note in the current folder",
    bindings: [{ command: "file-explorer:new-file", hotkey: key("N", "Mod") }],
    needs: "the Files core plugin"
  },
  {
    kind: "apply",
    section: "global",
    what: "New folder in the current folder",
    bindings: [{ command: "file-explorer:new-folder", hotkey: key("N", "Mod", "Shift") }],
    needs: "the Files core plugin"
  },

  // ---- Files
  {
    kind: "always",
    section: "files",
    what: "Rename",
    keys: { mac: "↩", other: "Enter" },
    plugin: EXPLORER
  },
  {
    kind: "always",
    section: "files",
    what: "Delete",
    keys: { mac: "⌘⌫", other: "Ctrl+Backspace or Delete" },
    plugin: EXPLORER
  },
  {
    kind: "always",
    section: "files",
    what: "Duplicate",
    keys: { mac: "⌘D", other: "Ctrl+D" },
    plugin: EXPLORER
  },
  {
    kind: "always",
    section: "files",
    what: "Copy",
    keys: { mac: "⌘C", other: "Ctrl+C" },
    plugin: EXPLORER
  },
  {
    kind: "always",
    section: "files",
    what: "Paste copied files into the folder",
    keys: { mac: "⌘V", other: "Ctrl+V" },
    plugin: EXPLORER
  },
  {
    kind: "apply",
    section: "files",
    what: "File info of the open picture, video, audio or 3D model",
    bindings: [{ command: "odd-files:show-file-info", hotkey: key("I", "Mod") }],
    needs: "Odd Files",
    // Italic while typing (Text section), File info on an open asset: Odd Files' command steps
    // aside anywhere else.
    shares: ["editor:toggle-italics"]
  },

  // ---- Text
  {
    kind: "apply",
    section: "text",
    what: "Find in this file",
    bindings: [{ command: "editor:open-search", hotkey: key("F", "Mod") }],
    needs: "Obsidian's editor"
  },
  {
    kind: "apply",
    section: "text",
    what: "Select the next match too (several cursors)",
    bindings: [{ command: own(SELECT_NEXT_MATCH), hotkey: key("D", "Mod") }],
    needs: "Odd Keys"
  },
  {
    kind: "apply",
    section: "text",
    what: "Move line up / down",
    bindings: [
      { command: "editor:swap-line-up", hotkey: key("ArrowUp", "Alt") },
      { command: "editor:swap-line-down", hotkey: key("ArrowDown", "Alt") }
    ],
    needs: "Obsidian's editor"
  },
  {
    kind: "apply",
    section: "text",
    what: "Copy line up / down",
    bindings: [
      { command: own(COPY_LINE_UP), hotkey: key("ArrowUp", "Alt", "Shift") },
      { command: own(COPY_LINE_DOWN), hotkey: key("ArrowDown", "Alt", "Shift") }
    ],
    needs: "Odd Keys"
  },
  {
    kind: "apply",
    section: "text",
    what: "Add a cursor above / below",
    bindings: [
      { command: "editor:add-cursor-above", hotkey: key("ArrowUp", "Mod", "Alt") },
      { command: "editor:add-cursor-below", hotkey: key("ArrowDown", "Mod", "Alt") }
    ],
    needs: "Obsidian's editor"
  },
  {
    kind: "always",
    section: "text",
    what: "Italic",
    keys: { mac: "⌘I", other: "Ctrl+I" }
  }
];
