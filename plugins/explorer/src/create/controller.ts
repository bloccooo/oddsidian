import { Menu, Notice, TFolder, setIcon } from "obsidian";
import { type NewFileKind, newFileKindsFromPlugins } from "@oddsidian/shared/obsidian";
import type ExplorerPlugin from "../main";
import { viewTypeForExtension } from "../open/registry";
import { TextFileModal } from "./modal";
import { CurrentPlace } from "./place";
import { uniqueFilePath } from "./names";

/**
 * The "New…" button at the top of the file list, next to New note / New folder: a menu with
 * canvas, text/code file, and whatever other plugins add (Figma link…, see NewFileKind).
 */
export class NewFileMenu {
  private buttons = new Set<HTMLElement>();
  private readonly place: CurrentPlace;

  constructor(private readonly plugin: ExplorerPlugin) {
    this.place = new CurrentPlace(plugin);
  }

  load() {
    const { app } = this.plugin;
    this.place.load();
    this.plugin.registerEvent(app.workspace.on("layout-change", () => this.addButtons()));
    app.workspace.onLayoutReady(() => this.addButtons());
  }

  unload() {
    this.place.unload();
    for (const b of this.buttons) b.remove();
    this.buttons.clear();
  }

  // ---- the button (private DOM; fails silently)

  private addButtons() {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("file-explorer")) {
      const bar = leaf.view.containerEl.querySelector(".nav-buttons-container");
      if (!bar || bar.querySelector(".odd-new-file-menu")) continue;
      const b = createDiv({ cls: "clickable-icon nav-action-button odd-new-file-menu" });
      setIcon(b, "file-plus-2");
      b.setAttribute("aria-label", "New canvas, code file…");
      b.onclick = (e) => this.showMenu(e);
      // Right after Obsidian's first two buttons: New note, New folder.
      bar.insertBefore(b, bar.children[2] ?? null);
      this.buttons.add(b);
    }
  }

  private showMenu(e: MouseEvent) {
    const menu = new Menu();
    for (const kind of this.kinds()) {
      menu.addItem((item) =>
        item
          .setTitle(kind.title)
          .setIcon(kind.icon)
          .onClick(() => kind.create(this.targetFolder()))
      );
    }
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("Text or code file…")
        .setIcon("file-code")
        .onClick(() => this.newTextFile(this.targetFolder()))
    );
    menu.showAtMouseEvent(e);
  }

  private kinds(): NewFileKind[] {
    const out: NewFileKind[] = [];
    if (this.canvasEnabled()) {
      out.push({
        title: "Canvas",
        icon: "layout-dashboard",
        create: (f) => void this.create(f, "Untitled", "canvas", "{}")
      });
    }
    return [...out, ...newFileKindsFromPlugins(this.plugin.app)];
  }

  /** Next to what you last clicked in the file list or last opened. */
  private targetFolder(): TFolder {
    return this.place.folder();
  }

  /** The Canvas core plugin is on? (Private registry; unknown → assume yes.) */
  private canvasEnabled(): boolean {
    const internal = (
      this.plugin.app as unknown as { internalPlugins?: { getEnabledPluginById?: (id: string) => unknown } }
    ).internalPlugins;
    if (typeof internal?.getEnabledPluginById !== "function") return true;
    return !!internal.getEnabledPluginById("canvas");
  }

  private newTextFile(folder: TFolder) {
    new TextFileModal(this.plugin.app, (name, ext) => {
      void this.create(folder, name, ext, "").then((ok) => {
        if (ok && viewTypeForExtension(this.plugin.app, ext) === null) {
          new Notice(
            `Obsidian can't edit .${ext} files yet. Add “${ext}” in Settings → Odd File Views → ` +
              "File types to open as code, then restart Obsidian."
          );
        }
      });
    }).open();
  }

  private async create(folder: TFolder, name: string, ext: string, content: string): Promise<boolean> {
    const { app } = this.plugin;
    const path = uniqueFilePath(
      folder.isRoot() ? "" : folder.path,
      name,
      ext,
      (p) => !!app.vault.getAbstractFileByPath(p)
    );
    try {
      const file = await app.vault.create(path, content);
      await app.workspace.getLeaf(false).openFile(file);
      return true;
    } catch (e) {
      new Notice(`Couldn't create the file: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
}
