// The recommended shortcuts: the keys most people know from VS Code, Finder and the like.
// Plain data, in the order shown in the settings tab.

import type { Binding, Hotkey } from "./hotkeys";

export const SELECT_NEXT_MATCH = "select-next-match";
export const COPY_LINE_UP = "copy-line-up";
export const COPY_LINE_DOWN = "copy-line-down";

/** Full command id of one of Odd Keys' own commands. */
const own = (id: string) => `odd-keys:${id}`;

const key = (key: string, ...modifiers: string[]): Hotkey => ({ modifiers, key });

/** A shortcut Odd Keys can set for you (Apply). */
export interface Recommended {
  kind: "apply";
  /** Very short: what pressing it does. */
  what: string;
  bindings: Binding[];
  /** Shown as "Needs …" when one of the commands doesn't exist (its plugin is off). */
  needs: string;
  /** Commands that keep the same key on purpose (each runs only where it makes sense). */
  shares?: string[];
}

/** A key another Odd plugin handles itself: listed for the cheat sheet, nothing to apply. */
export interface AlwaysOn {
  kind: "always";
  what: string;
  keys: { mac: string; other: string };
  /** Plugin id and name. */
  plugin: string;
  pluginName: string;
}

export type Row = Recommended | AlwaysOn;

export const ROWS: Row[] = [
  {
    kind: "apply",
    what: "New note",
    bindings: [{ command: "file-explorer:new-file", hotkey: key("N", "Mod") }],
    needs: "the Files core plugin"
  },
  {
    kind: "apply",
    what: "New folder",
    bindings: [{ command: "file-explorer:new-folder", hotkey: key("N", "Mod", "Shift") }],
    needs: "the Files core plugin"
  },
  {
    kind: "always",
    what: "Delete the clicked file or folder",
    keys: { mac: "⌘⌫", other: "Ctrl+Backspace or Delete" },
    plugin: "odd-explorer",
    pluginName: "Odd Explorer"
  },
  {
    kind: "always",
    what: "Rename the clicked file or folder",
    keys: { mac: "↩", other: "Enter" },
    plugin: "odd-explorer",
    pluginName: "Odd Explorer"
  },
  {
    kind: "always",
    what: "Duplicate the clicked file or folder",
    keys: { mac: "⌘D", other: "Ctrl+D" },
    plugin: "odd-explorer",
    pluginName: "Odd Explorer"
  },
  {
    kind: "always",
    what: "Copy the clicked file or folder",
    keys: { mac: "⌘C", other: "Ctrl+C" },
    plugin: "odd-explorer",
    pluginName: "Odd Explorer"
  },
  {
    kind: "always",
    what: "Paste copied files into the clicked folder",
    keys: { mac: "⌘V", other: "Ctrl+V" },
    plugin: "odd-explorer",
    pluginName: "Odd Explorer"
  },
  {
    kind: "apply",
    what: "Find a file by name",
    bindings: [
      { command: "switcher:open", hotkey: key("P", "Mod") },
      { command: "switcher:open", hotkey: key("O", "Mod") }
    ],
    needs: "the Quick switcher core plugin"
  },
  {
    kind: "apply",
    what: "Run a command",
    bindings: [{ command: "command-palette:open", hotkey: key("P", "Mod", "Shift") }],
    needs: "the Command palette core plugin"
  },
  {
    kind: "apply",
    what: "Find in this file",
    bindings: [{ command: "editor:open-search", hotkey: key("F", "Mod") }],
    needs: "Obsidian's editor"
  },
  {
    kind: "apply",
    what: "Search all files",
    bindings: [{ command: "global-search:open", hotkey: key("F", "Mod", "Shift") }],
    needs: "the Search core plugin"
  },
  {
    kind: "apply",
    what: "Move line up / down",
    bindings: [
      { command: "editor:swap-line-up", hotkey: key("ArrowUp", "Alt") },
      { command: "editor:swap-line-down", hotkey: key("ArrowDown", "Alt") }
    ],
    needs: "Obsidian's editor"
  },
  {
    kind: "apply",
    what: "Copy line up / down",
    bindings: [
      { command: own(COPY_LINE_UP), hotkey: key("ArrowUp", "Alt", "Shift") },
      { command: own(COPY_LINE_DOWN), hotkey: key("ArrowDown", "Alt", "Shift") }
    ],
    needs: "Odd Keys"
  },
  {
    kind: "apply",
    what: "Add a cursor above / below",
    bindings: [
      { command: "editor:add-cursor-above", hotkey: key("ArrowUp", "Mod", "Alt") },
      { command: "editor:add-cursor-below", hotkey: key("ArrowDown", "Mod", "Alt") }
    ],
    needs: "Obsidian's editor"
  },
  {
    kind: "apply",
    what: "Select the next match too",
    bindings: [{ command: own(SELECT_NEXT_MATCH), hotkey: key("D", "Mod") }],
    needs: "Odd Keys"
  },
  {
    kind: "apply",
    what: "File info (pictures, video, audio, 3D)",
    bindings: [{ command: "odd-files:show-file-info", hotkey: key("I", "Mod") }],
    needs: "Odd Files",
    // Italic while typing, File info on an open asset: Odd Files' command steps aside otherwise.
    shares: ["editor:toggle-italics"]
  }
];
