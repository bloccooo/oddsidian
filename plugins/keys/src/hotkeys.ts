// Comparing, showing and applying hotkeys. Pure (tested): Obsidian is reached through `Hotkeys`.

/** A hotkey as Obsidian stores it in hotkeys.json: `{ modifiers: ["Mod", "Shift"], key: "P" }`. */
export interface Hotkey {
  modifiers: string[];
  key: string;
}

/** One key for one command. */
export interface Binding {
  command: string;
  hotkey: Hotkey;
}

/** What Odd Keys needs from Obsidian's hotkey settings (see obsidian-hotkeys.ts). */
export interface Hotkeys {
  /** Every command that has, or might have, a key: registered ones and ones in the user's file. */
  commandIds(): string[];
  exists(command: string): boolean;
  name(command: string): string;
  /** The keys a command answers to now: the user's own if set, else its default. */
  keysOf(command: string): Hotkey[];
}

/** Same key on this platform: "Mod" is ⌘ on macOS and Ctrl elsewhere; letters ignore case. */
export function sameHotkey(a: Hotkey, b: Hotkey, mac: boolean): boolean {
  const mods = (h: Hotkey) =>
    h.modifiers
      .map((m) => (m === "Mod" ? (mac ? "Meta" : "Ctrl") : m))
      .sort()
      .join(",");
  return mods(a) === mods(b) && a.key.toLowerCase() === b.key.toLowerCase();
}

const MAC_MODIFIERS: [string, string][] = [
  ["Ctrl", "⌃"],
  ["Alt", "⌥"],
  ["Shift", "⇧"],
  ["Mod", "⌘"],
  ["Meta", "⌘"]
];
const OTHER_MODIFIERS: [string, string][] = [
  ["Mod", "Ctrl"],
  ["Ctrl", "Ctrl"],
  ["Meta", "Win"],
  ["Alt", "Alt"],
  ["Shift", "Shift"]
];
const MAC_KEYS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Backspace: "⌫",
  Enter: "↩"
};

/** "⌘⇧P" on macOS, "Ctrl+Shift+P" elsewhere. */
export function formatHotkey(h: Hotkey, mac: boolean): string {
  const key = mac ? (MAC_KEYS[h.key] ?? h.key.toUpperCase()) : h.key.length === 1 ? h.key.toUpperCase() : h.key;
  // In the platform's usual order; Mod + Meta on a Mac (or Mod + Ctrl elsewhere) shown once.
  const mods = (mac ? MAC_MODIFIERS : OTHER_MODIFIERS).filter(([m]) => h.modifiers.includes(m)).map(([, s]) => s);
  const unique = [...new Set(mods)];
  return mac ? unique.join("") + key : [...unique, key].join("+");
}

/** Commands other than the binding's own (and the ones it shares with) that answer to its key. */
export function takenBy(b: Binding, shares: readonly string[], hk: Hotkeys, mac: boolean): string[] {
  return hk
    .commandIds()
    .filter((id) => id !== b.command && !shares.includes(id))
    .filter((id) => hk.keysOf(id).some((h) => sameHotkey(h, b.hotkey, mac)));
}

/** Set up: the command answers to the key and nothing else (but the shared ones) does. */
export function isApplied(b: Binding, shares: readonly string[], hk: Hotkeys, mac: boolean): boolean {
  return hk.keysOf(b.command).some((h) => sameHotkey(h, b.hotkey, mac)) && takenBy(b, shares, hk, mac).length === 0;
}

/**
 * The new key lists that apply these bindings: each command gets its key added (keeping the keys
 * it has), and other commands with that key lose it (except the shared ones). Only commands whose
 * keys change are listed. Bindings are applied in order, each seeing the ones before.
 */
export function planApply(
  bindings: readonly { binding: Binding; shares: readonly string[] }[],
  hk: Hotkeys,
  mac: boolean
): Map<string, Hotkey[]> {
  const changes = new Map<string, Hotkey[]>();
  const keysOf = (id: string) => changes.get(id) ?? hk.keysOf(id);
  const view: Hotkeys = { ...hk, keysOf, commandIds: () => hk.commandIds() };
  for (const { binding: b, shares } of bindings) {
    for (const id of takenBy(b, shares, view, mac)) {
      changes.set(
        id,
        keysOf(id).filter((h) => !sameHotkey(h, b.hotkey, mac))
      );
    }
    const own = keysOf(b.command);
    if (!own.some((h) => sameHotkey(h, b.hotkey, mac))) {
      changes.set(b.command, [...own, { modifiers: [...b.hotkey.modifiers], key: b.hotkey.key }]);
    }
  }
  return changes;
}
