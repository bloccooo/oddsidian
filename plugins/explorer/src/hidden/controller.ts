import { loadLocal } from "@oddsidian/shared/obsidian";
import { FileSystemAdapter, Notice, TFile, TFolder, debounce, setIcon } from "obsidian";
import type ExplorerPlugin from "../main";
import {
  type DiskEntry,
  type VaultSide,
  biggestHiddenFolder,
  excluder,
  planHide,
  planReveal,
  revealedWithin
} from "./plan";
import { MAX_ENTRIES, scanHidden } from "./scan";

/**
 * Obsidian's private hook that turns disk events into vault files. Obsidian filters out
 * dot-paths *before* calling it, so calling it ourselves makes dot-files appear in the
 * file list like any other file. Not public API: if it disappears, the toggle says so.
 */
type VaultOnChange = (
  type: "file-created" | "folder-created" | "modified" | "file-removed" | "folder-removed",
  path: string,
  oldPath?: string,
  stat?: { type: "file" | "folder"; ctime: number; mtime: number; size: number }
) => void;

const SHOWN_KEY = "odd-explorer:showHidden";

/** The disk methods Obsidian deletes and trashes with (each takes the vault path first). */
const DELETERS = ["remove", "rmdir", "trashSystem", "trashLocal"] as const;
type Deleter = (path: string, ...rest: unknown[]) => Promise<unknown>;

export class HiddenFiles {
  private revealed = new Set<string>();
  private running = false;
  private again = false;
  private buttons = new Set<HTMLElement>();
  /** "Too many hidden files" / "couldn't look" was said since hidden files were turned on: not again on every rescan. */
  private warned = false;
  /** The adapter's own delete methods, put back on unload. */
  private originals = new Map<string, { original: Deleter; wrapper: Deleter }>();
  readonly rescanSoon = debounce(() => void this.sync(), 800, true);

  constructor(private readonly plugin: ExplorerPlugin) {}

  get shown(): boolean {
    return loadLocal(this.plugin.app, SHOWN_KEY, false);
  }

  private get onChange(): VaultOnChange | null {
    const vault = this.plugin.app.vault as unknown as { onChange?: VaultOnChange };
    return typeof vault.onChange === "function" ? vault.onChange.bind(vault) : null;
  }

  supported(): boolean {
    return this.plugin.app.vault.adapter instanceof FileSystemAdapter && this.onChange !== null;
  }

  load() {
    const { app } = this.plugin;
    this.plugin.addCommand({
      id: "toggle-hidden",
      name: "Show or hide hidden files (.git, .obsidian, .gitignore…)",
      callback: () => void this.toggle()
    });
    this.plugin.registerDomEvent(window, "focus", () => this.shown && this.rescanSoon());
    for (const ev of ["create", "delete", "rename"] as const) {
      this.plugin.registerEvent(app.vault.on(ev as "create", () => this.shown && this.rescanSoon()));
    }
    this.plugin.registerInterval(window.setInterval(() => this.shown && this.rescanSoon(), 15_000));
    this.plugin.registerEvent(app.workspace.on("layout-change", () => this.addButtons()));
    this.watchDeletes();
    app.workspace.onLayoutReady(() => {
      this.addButtons();
      if (this.shown) void this.sync();
    });
  }

  /** Removes everything we added (plugin disabled): the vault goes back to normal. */
  unload() {
    const adapter = this.plugin.app.vault.adapter as unknown as Record<string, Deleter>;
    // Only if nobody wrapped it after us; otherwise we'd undo their change too.
    for (const [name, { original, wrapper }] of this.originals) if (adapter[name] === wrapper) adapter[name] = original;
    this.originals.clear();
    this.hideAll();
    for (const b of this.buttons) b.remove();
    this.buttons.clear();
  }

  async toggle() {
    if (!this.supported()) {
      new Notice("Showing hidden files isn't available here (desktop only, or this Obsidian version changed).");
      return;
    }
    const next = !this.shown;
    this.plugin.app.saveLocalStorage(SHOWN_KEY, next);
    this.renderButtons();
    if (next) {
      this.warned = false;
      if (await this.sync()) new Notice("Hidden files are now shown in the file list.");
    } else {
      this.hideAll();
      new Notice("Hidden files are hidden again.");
    }
  }

  private vaultSide(): VaultSide {
    const vault = this.plugin.app.vault;
    return {
      get(path) {
        const f = vault.getAbstractFileByPath(path);
        if (f instanceof TFile) return { type: "file", mtime: f.stat.mtime, size: f.stat.size };
        if (f instanceof TFolder) return { type: "folder", mtime: 0, size: 0 };
        return null;
      }
    };
  }

  /** Brings the file list in line with the disk. Safe to call often. False if the scan failed. */
  async sync(): Promise<boolean> {
    if (!this.shown || !this.supported()) return true;
    if (this.running) {
      this.again = true;
      return true;
    }
    this.running = true;
    try {
      const { app } = this.plugin;
      const adapter = app.vault.adapter as FileSystemAdapter;
      const fs = require("node:fs") as typeof import("node:fs");
      const path = require("node:path") as typeof import("node:path");
      const isExcluded = excluder(this.plugin.settings.hiddenPatterns);
      // Look for dot-children in every visible folder (and the root).
      const folders = app.vault
        .getAllLoadedFiles()
        .filter((f): f is TFolder => f instanceof TFolder)
        .map((f) => (f.isRoot() ? "" : f.path))
        .filter((p) => !this.revealed.has(p));
      const { entries, truncated } = await scanHidden(fs, path, adapter.getBasePath(), folders, isExcluded);
      if (!this.shown) return true; // toggled off while scanning
      this.apply(entries);
      if (truncated && !this.warned) {
        this.warned = true;
        const big = biggestHiddenFolder(entries);
        new Notice(
          `Only the first ${MAX_ENTRIES} hidden files are shown.` +
            (big ? ` Most are in “${big}”: add it under Settings → Odd Explorer → Never show to leave it out.` : ""),
          10_000
        );
      }
      return true;
    } catch (e) {
      console.error("[odd-explorer] scanning hidden files failed", e);
      if (!this.warned) {
        this.warned = true;
        new Notice("Couldn't look for hidden files. Try again, or restart Obsidian.");
      }
      return false;
    } finally {
      this.running = false;
      if (this.again) {
        this.again = false;
        this.rescanSoon();
      }
    }
  }

  private apply(entries: DiskEntry[]) {
    const onChange = this.onChange;
    if (!onChange) return;
    const plan = planReveal(entries, this.revealed, this.vaultSide());
    for (const r of plan.remove) onChange(r.type === "file" ? "file-removed" : "folder-removed", r.path);
    for (const e of plan.add) {
      const stat = { type: e.type, ctime: e.ctime, mtime: e.mtime, size: e.size };
      onChange(e.type === "file" ? "file-created" : "folder-created", e.path, undefined, stat);
    }
    const open = this.openPaths();
    for (const e of plan.modify) {
      const stat = { ctime: e.ctime, mtime: e.mtime, size: e.size };
      if (open.has(e.path)) {
        // Open in a tab: tell Obsidian, so the view reloads the new content.
        onChange("modified", e.path, undefined, { type: "file", ...stat });
      } else {
        // Not open: just refresh the size/date quietly. Firing "modified" for every change
        // in .git would make other plugins (git-sync) react to their own git commands.
        const f = this.plugin.app.vault.getAbstractFileByPath(e.path);
        if (f instanceof TFile) Object.assign(f.stat, stat);
      }
    }
    this.revealed = plan.revealed;
  }

  /**
   * Obsidian learns about deletions from its disk watcher, which ignores dot-paths, so a deleted
   * hidden file stayed in the list until the next scan. We follow the adapter's delete methods
   * and take the item (and what was inside it) out of the list as soon as it's gone from disk.
   */
  private watchDeletes() {
    if (!this.supported()) return;
    const adapter = this.plugin.app.vault.adapter as unknown as Record<string, Deleter>;
    for (const name of DELETERS) {
      const original = adapter[name];
      if (typeof original !== "function") continue;
      const wrapper: Deleter = async (path, ...rest) => {
        const result = await original.call(adapter, path, ...rest);
        if (typeof path === "string") this.forget(path);
        return result;
      };
      this.originals.set(name, { original, wrapper });
      adapter[name] = wrapper;
    }
  }

  private forget(path: string) {
    const onChange = this.onChange;
    if (!onChange || !this.revealed.has(path)) return;
    const fs = require("node:fs") as typeof import("node:fs");
    const nodePath = require("node:path") as typeof import("node:path");
    const base = (this.plugin.app.vault.adapter as FileSystemAdapter).getBasePath();
    if (fs.existsSync(nodePath.join(base, path))) return; // still there (a trash that fell back, failed…)
    const gone = revealedWithin(this.revealed, path);
    for (const r of planHide(gone, this.vaultSide())) {
      onChange(r.type === "file" ? "file-removed" : "folder-removed", r.path);
    }
    for (const p of gone) this.revealed.delete(p);
  }

  private openPaths(): Set<string> {
    const out = new Set<string>();
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      const file = (leaf.view as { file?: TFile | null }).file;
      if (file) out.add(file.path);
    });
    return out;
  }

  private hideAll() {
    const onChange = this.onChange;
    if (onChange) {
      for (const r of planHide(this.revealed, this.vaultSide())) {
        onChange(r.type === "file" ? "file-removed" : "folder-removed", r.path);
      }
    }
    this.revealed.clear();
  }

  // ---- the eye button in the file list header (private DOM; fails silently)

  private addButtons() {
    if (!this.supported()) return;
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("file-explorer")) {
      const bar = leaf.view.containerEl.querySelector(".nav-buttons-container");
      if (!bar || bar.querySelector(".odd-hidden-toggle")) continue;
      const b = bar.createDiv({ cls: "clickable-icon nav-action-button odd-hidden-toggle" });
      b.onclick = () => void this.toggle();
      this.buttons.add(b);
    }
    this.renderButtons();
  }

  private renderButtons() {
    for (const b of this.buttons) {
      if (!b.isConnected) {
        this.buttons.delete(b);
        continue;
      }
      setIcon(b, this.shown ? "eye" : "eye-off");
      b.setAttribute("aria-label", this.shown ? "Hide hidden files" : "Show hidden files (.gitignore…)");
      b.toggleClass("is-active", this.shown);
    }
  }
}
