// Small Obsidian helpers shared by the plugins. Import from "@oddsidian/shared/obsidian"
// (kept out of the main entry so the relay never pulls in Obsidian types).
import {
  type App,
  FileView,
  Notice,
  Platform,
  type Plugin,
  type RequestUrlResponse,
  Setting,
  type TFile,
  type TFolder,
  type WorkspaceLeaf,
  requestUrl
} from "obsidian";
import { RELAY_METHOD, type RelayConnection, VAULT_API_PATHS, type VaultStatus } from "./relay";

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

/**
 * Personal (per-device) setting, never written to the committed data.json. Gives `fallback` when
 * nothing is stored, or when the stored value isn't of the same kind (string, number, array…).
 */
export function loadLocal<T>(app: App, key: string, fallback: T): T {
  const v = app.loadLocalStorage(key) as unknown;
  if (v === null || v === undefined) return fallback;
  if (fallback === null || fallback === undefined) return v as T;
  const sameKind = Array.isArray(fallback) ? Array.isArray(v) : typeof v === typeof fallback;
  return sameKind ? (v as T) : fallback;
}

/** A plugin's team settings (data.json, committed), over its defaults. */
export async function loadSettings<T extends object>(plugin: Plugin, defaults: T): Promise<T> {
  return { ...defaults, ...((await plugin.loadData()) as Partial<T> | null) };
}

/** The view type a tab is saved as (the placeholder of a plugin not loaded yet keeps it too). */
function savedType(leaf: WorkspaceLeaf): string {
  return leaf.getViewState().type;
}

/**
 * Whether a tab shows Obsidian's placeholder (ghost icon, raw type as name) although its plugin
 * now handles that view type. Happens because Odd Manager turns the team plugins on after
 * Obsidian has restored the tabs, and while it updates them: Obsidian then even saves the
 * ghost icon, and shows it again at every start until the tab is clicked.
 */
function isGhost(app: App, leaf: WorkspaceLeaf): boolean {
  const registry = (app as unknown as { viewRegistry?: { viewByType?: Record<string, unknown> } }).viewRegistry;
  const type = savedType(leaf);
  if (!registry?.viewByType?.[type]) return false;
  return /ghost/.test(leaf.view.getIcon()) || (!leaf.isDeferred && leaf.view.getViewType() !== type);
}

/** Rebuilds a ghost tab with its real view (right icon and name). Other tabs are left as they are. */
export async function reviveLeaf(app: App, leaf: WorkspaceLeaf): Promise<void> {
  if (!isGhost(app, leaf)) return;
  if (leaf.isDeferred) await leaf.loadIfDeferred();
  else await leaf.setViewState({ ...leaf.getViewState(), active: false });
}

/**
 * Public method called on every plugin once Odd Manager has turned the team plugins on and
 * rebuilt their ghost tabs: the moment to make sure a single tab (File info) isn't there twice.
 */
export const LEAVES_REVIVED = "oddLeavesRevived";

/**
 * Rebuilds every ghost tab (see isGhost), saves the layout so the right icons stick, then
 * tells the plugins (LEAVES_REVIVED). A plugin that checked for its tab while it was still a
 * ghost may not have recognised it and made a second one: this is when it tidies up.
 */
export async function reviveAllLeaves(app: App): Promise<void> {
  const ghosts: WorkspaceLeaf[] = [];
  app.workspace.iterateAllLeaves((leaf) => {
    if (isGhost(app, leaf)) ghosts.push(leaf);
  });
  for (const leaf of ghosts) {
    try {
      await reviveLeaf(app, leaf);
    } catch (e) {
      console.warn("[oddsidian] couldn't rebuild a tab", savedType(leaf), e);
    }
  }
  if (ghosts.length) app.workspace.requestSaveLayout();
  callPlugins(app, LEAVES_REVIVED);
}

/**
 * The single sidebar tab of a view type, made once. Looks at the saved view type of every tab
 * (not just loaded ones: tabs not shown yet, or of a plugin that's reloading, still count) and
 * closes duplicates left over from older versions or updates. A kept ghost tab gets rebuilt.
 */
export async function singleLeaf(app: App, type: string, create = true): Promise<WorkspaceLeaf | null> {
  const found: WorkspaceLeaf[] = [];
  app.workspace.iterateAllLeaves((leaf) => {
    if (savedType(leaf) === type || leaf.view.getViewType() === type) found.push(leaf);
  });
  // Keep a working tab over a ghost one when there's both.
  found.sort((a, b) => Number(isGhost(app, a)) - Number(isGhost(app, b)));
  const [keep, ...extra] = found;
  for (const leaf of extra) leaf.detach();
  if (keep) {
    await reviveLeaf(app, keep);
    if (extra.length) app.workspace.requestSaveLayout();
    return keep;
  }
  if (!create) return null;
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

const RELAY_TIMEOUT_MS = 15_000;

/**
 * A request to the relay, with the team token when there is one. Throws a plain-language error
 * when the relay can't be reached, doesn't answer within `timeoutMs`, refuses the token or fails
 * (the raw error goes to the console); statuses listed in `allow` come back as they are.
 */
export async function relayRequest(
  c: { url: string; token: string },
  path: string,
  opts: { method?: "GET" | "POST"; allow?: number[]; timeoutMs?: number } = {}
): Promise<RequestUrlResponse> {
  let res: RequestUrlResponse;
  let timer = 0;
  try {
    // requestUrl can't be cancelled: past the timeout its answer is just ignored.
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(new RelayTimeout()), opts.timeoutMs ?? RELAY_TIMEOUT_MS);
    });
    const request = requestUrl({
      url: c.url + path,
      method: opts.method ?? "GET",
      headers: c.token ? { Authorization: `Bearer ${c.token}` } : {},
      throw: false
    });
    res = await Promise.race([request, timeout]);
  } catch (e) {
    // `throw: false` only covers HTTP errors: no network still throws (raw Electron text).
    console.warn("[oddsidian] relay unreachable:", c.url + path, e);
    throw new Error(
      e instanceof RelayTimeout
        ? "The relay didn't answer. Try again in a moment."
        : "Can't reach the relay. Check your internet connection."
    );
  } finally {
    window.clearTimeout(timer);
  }
  if (opts.allow?.includes(res.status)) return res;
  if (res.status === 401 || res.status === 403) {
    throw new Error(
      "The relay refused the team token. Check the vault name and the token in Settings → Odd Manager → Relay."
    );
  }
  if (res.status >= 400) {
    console.warn(`[oddsidian] relay error ${res.status}:`, c.url + path);
    throw new Error(`The relay had a problem (error ${res.status}). Try again later.`);
  }
  return res;
}

class RelayTimeout extends Error {}

/** The relay's copy of the vault: which commit it serves and whether the last fetch worked. */
export async function relayVaultStatus(c: RelayConnection): Promise<VaultStatus> {
  return (await relayRequest(c, VAULT_API_PATHS.status(c.vault))).json as VaultStatus;
}

/** Asks the relay to fetch the vault now; resolves with its status afterwards. */
export async function relayVaultSync(c: RelayConnection): Promise<VaultStatus> {
  // 502 = the relay answered but couldn't fetch the vault: the status explains why.
  const res = await relayRequest(c, VAULT_API_PATHS.sync(c.vault), { method: "POST", allow: [502] });
  return res.json as VaultStatus;
}

/**
 * Whether a `file-menu` comes from right-clicking in the file list (its `source` argument).
 * The file list's menu is kept short: file actions live in the tab's buttons and the panels.
 */
export function isFileListMenu(source: string | undefined): boolean {
  return source === "file-explorer-context-menu";
}

/**
 * Whether a `file-menu` is a tab's own menu: its ⋯ button or a right-click on the tab
 * (its `source` argument). Kept to Obsidian's items: ours live in the tab's buttons and panels.
 */
export function isTabMenu(source: string | undefined): boolean {
  return source === "more-options" || source === "tab-header";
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

/**
 * The tab already showing this file, if any (main area or a separate window, not the sidebars).
 * Also finds tabs restored at startup and not shown yet: those only know their file by its path.
 */
export function leafShowing(app: App, file: TFile): WorkspaceLeaf | null {
  const { workspace } = app;
  let found: WorkspaceLeaf | null = null;
  workspace.iterateAllLeaves((leaf) => {
    if (found) return;
    const root = leaf.getRoot();
    if (root === workspace.leftSplit || root === workspace.rightSplit) return;
    const shown = leaf.view instanceof FileView ? leaf.view.file : null;
    if (shown === file || (!shown && leaf.getViewState().state?.file === file.path)) found = leaf;
  });
  return found;
}

/**
 * Shows a file, focused: the tab already showing it, else a new tab (`newTab`) or the current
 * one. Returns that tab.
 */
export async function showFile(app: App, file: TFile, newTab: boolean): Promise<WorkspaceLeaf> {
  let leaf = leafShowing(app, file);
  if (leaf) await leaf.loadIfDeferred();
  else {
    leaf = app.workspace.getLeaf(newTab ? "tab" : false);
    await leaf.openFile(file);
  }
  app.workspace.setActiveLeaf(leaf, { focus: true });
  await app.workspace.revealLeaf(leaf);
  return leaf;
}
