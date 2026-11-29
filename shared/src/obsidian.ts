// Small Obsidian helpers shared by the plugins. Import from "@oddsidian/shared/obsidian"
// (kept out of the main entry so the relay never pulls in Obsidian types).
import { type App, Notice, Platform } from "obsidian";

interface AppWithPrivates {
  openWithDefaultApp?: (path: string) => void;
  showInFolder?: (path: string) => void;
}

/** Opens a vault file in the OS default app (Excel, Photoshop…). Desktop only. */
export function openWithDefaultApp(app: App, path: string): void {
  const fn = (app as unknown as AppWithPrivates).openWithDefaultApp;
  if (Platform.isDesktopApp && typeof fn === "function") fn.call(app, path);
  else new Notice("Opening files in another app works only on desktop.");
}

/** Reveals a vault file in Finder / Explorer. Desktop only. */
export function showInFolder(app: App, path: string): void {
  const fn = (app as unknown as AppWithPrivates).showInFolder;
  if (Platform.isDesktopApp && typeof fn === "function") fn.call(app, path);
  else new Notice("Showing files in the system file manager works only on desktop.");
}

/** Personal (per-device) setting, never written to the committed data.json. */
export function loadLocal<T>(app: App, key: string, fallback: T): T {
  const v = app.loadLocalStorage(key) as unknown;
  return v === null || v === undefined ? fallback : (v as T);
}
