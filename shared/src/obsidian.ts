// Small Obsidian helpers shared by the plugins. Import from "@oddsidian/shared/obsidian"
// (kept out of the main entry so the relay never pulls in Obsidian types).
import { type App, Notice, Platform, Setting, type TFolder, type WorkspaceLeaf } from "obsidian";
import { RELAY_METHOD, type RelayConnection } from "./relay";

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

/**
 * The single sidebar tab of a view type, made once. Looks at the saved view type of every tab
 * (not just loaded ones: tabs not shown yet, or of a plugin that's reloading, still count) and
 * closes duplicates left over from older versions or updates.
 */
export async function singleLeaf(app: App, type: string, create = true): Promise<WorkspaceLeaf | null> {
  const found: WorkspaceLeaf[] = [];
  app.workspace.iterateAllLeaves((leaf) => {
    if (leaf.getViewState().type === type) found.push(leaf);
  });
  const [keep, ...extra] = found;
  for (const leaf of extra) leaf.detach();
  if (keep || !create) return keep ?? null;
  const leaf = app.workspace.getRightLeaf(false);
  await leaf?.setViewState({ type, active: false });
  return leaf;
}

/**
 * An entry in Odd Explorer's "New…" menu (top of the file list). Any plugin can add some by
 * having a public `newFileKinds(): NewFileKind[]` method: the explorer asks every enabled
 * plugin each time the menu opens, so nothing breaks when one is missing or reloading.
 */
export interface NewFileKind {
  /** Menu text, e.g. "Figma link". */
  title: string;
  /** Lucide icon name. */
  icon: string;
  /** Creates the file in `folder` (and usually opens it). */
  create: (folder: TFolder) => void;
}

/** Collects `newFileKinds()` from every enabled plugin. Private plugin registry, guarded. */
export function newFileKindsFromPlugins(app: App): NewFileKind[] {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins ?? {};
  const out: NewFileKind[] = [];
  for (const plugin of Object.values(plugins)) {
    const fn = (plugin as { newFileKinds?: unknown } | null)?.newFileKinds;
    if (typeof fn !== "function") continue;
    try {
      const kinds = fn.call(plugin) as unknown;
      if (Array.isArray(kinds)) out.push(...(kinds as NewFileKind[]));
    } catch (e) {
      console.warn("[oddsidian] a plugin's newFileKinds() failed", e);
    }
  }
  return out;
}

/**
 * Tells the other Odd plugins that this person just added these files or folders (vault paths),
 * e.g. Odd Explorer's paste. Any plugin with a public `filesAdded(paths: string[])` method gets
 * them (Odd Images converts the pictures). Private plugin registry, guarded.
 */
export function announceFilesAdded(app: App, paths: string[]): void {
  if (paths.length === 0) return;
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins ?? {};
  for (const plugin of Object.values(plugins)) {
    const fn = (plugin as { filesAdded?: unknown } | null)?.filesAdded;
    if (typeof fn !== "function") continue;
    try {
      fn.call(plugin, paths);
    } catch (e) {
      console.warn("[oddsidian] a plugin's filesAdded() failed", e);
    }
  }
}

/**
 * The public method `name` of the first enabled plugin that has one, bound to it (or null).
 * How Odd plugins use each other without hard dependencies, e.g. Odd Tables asks Odd Comments
 * for `commentOnTableCell`. Private plugin registry, guarded.
 */
export function pluginMethod<F extends (...args: never[]) => unknown>(app: App, name: string): F | null {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins ?? {};
  for (const plugin of Object.values(plugins)) {
    const fn = (plugin as Record<string, unknown> | null)?.[name];
    if (typeof fn === "function") return fn.bind(plugin) as F;
  }
  return null;
}

/** Calls the public method `name` on every enabled plugin that has one and collects the answers. */
export function collectFromPlugins<T>(app: App, name: string): T[] {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins ?? {};
  const out: T[] = [];
  for (const plugin of Object.values(plugins)) {
    const fn = (plugin as Record<string, unknown> | null)?.[name];
    if (typeof fn !== "function") continue;
    try {
      const v = fn.call(plugin) as T | null | undefined;
      if (v !== null && v !== undefined) out.push(v);
    } catch (e) {
      console.warn(`[oddsidian] a plugin's ${name}() failed`, e);
    }
  }
  return out;
}

/** Calls the public method `name` on every enabled plugin that has one (errors are logged). */
export function callPlugins(app: App, name: string, ...args: unknown[]): void {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins ?? {};
  for (const plugin of Object.values(plugins)) {
    const fn = (plugin as Record<string, unknown> | null)?.[name];
    if (typeof fn !== "function") continue;
    try {
      fn.apply(plugin, args);
    } catch (e) {
      console.warn(`[oddsidian] a plugin's ${name}() failed`, e);
    }
  }
}

/**
 * The relay connection set in Settings → Odd Manager → Relay, or null when relay features are
 * off or not fully set up (Odd Manager missing, no URL, vault name or token).
 */
export function relayConnection(app: App): RelayConnection | null {
  return pluginMethod<() => RelayConnection | null>(app, RELAY_METHOD)?.() ?? null;
}

/**
 * Whether a `file-menu` comes from right-clicking in the file list (its `source` argument).
 * The file list's menu is kept short: file actions live in the tab's ⋯ menu and the panels.
 */
export function isFileListMenu(source: string | undefined): boolean {
  return source === "file-explorer-context-menu";
}

/** Opens Settings on a plugin's tab (private `app.setting`, guarded). */
export function openPluginSettings(app: App, pluginId: string): void {
  const setting = (app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
  if (!setting) return;
  setting.open();
  setting.openTabById(pluginId);
}

// ---- Settings tabs (layout and wording rules: README "Writing settings pages") ----

/** First row of a settings tab: "**Odd Gallery:** what it lets you do, in one sentence." */
export function settingsIntro(el: HTMLElement, pluginName: string, summary: string): Setting {
  return new Setting(el).setName(
    createFragment((f) => {
      f.createEl("strong", { text: `${pluginName}:` });
      f.appendText(` ${summary}`);
    })
  );
}

/**
 * Heading of a group of settings, saying who they apply to: "Vault settings" (data.json,
 * committed: the whole team) or "My preferences" (local storage: only this person, this computer).
 * Vault settings come first, My preferences right before How it works.
 */
export function settingsSection(el: HTMLElement, who: "vault" | "mine"): Setting {
  return new Setting(el).setName(who === "vault" ? "Vault settings" : "My preferences").setHeading();
}

/** One "How it works" box: the feature, then where it is and what it does. */
export type HowItWorksItem = [feature: string, explanation: string | DocumentFragment];

/** A "How it works" heading and one box per main feature. */
export function settingsHowItWorks(el: HTMLElement, items: HowItWorksItem[]): void {
  new Setting(el).setName("How it works").setHeading();
  for (const [feature, explanation] of items) new Setting(el).setName(feature).setDesc(explanation);
}

/**
 * Light secondary text at the very bottom of a tab, outside any box: which other Odd plugins
 * this one needs or works with, and the few behind-the-scenes facts worth knowing.
 */
export function settingsFootnote(el: HTMLElement, text: string): HTMLElement {
  return el.createEl("p", { cls: "setting-item-description", text });
}

/** A setting row with a toggle. `onChange` saves the value (shared or local, the caller knows). */
export function toggleSetting(
  el: HTMLElement,
  name: string,
  desc: string,
  value: boolean,
  onChange: (value: boolean) => unknown
): Setting {
  return new Setting(el)
    .setName(name)
    .setDesc(desc)
    .addToggle((t) => t.setValue(value).onChange((v) => void onChange(v)));
}
