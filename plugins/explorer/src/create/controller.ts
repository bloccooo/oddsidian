import { Menu, Notice, TFolder, setIcon } from "obsidian";
import { type NewFileKind, newFileKindsFromPlugins } from "@oddsidian/shared/obsidian";
import type ExplorerPlugin from "../main";
import { CODE_VIEW_TYPE } from "@oddsidian/shared";
import { hasViewType, viewTypeForExtension } from "../open/registry";
import { TextFileModal } from "./modal";
import { CurrentPlace } from "./place";
import { uniqueFilePath } from "./names";

/** Marks Obsidian's own New note button, hidden while ours (which has Note first) is there. */
const HIDDEN_ATTR = "data-odd-hidden";

/**
 * The "New…" button, first at the top of the file list: a menu with note, canvas, text/code
 * file, and whatever other plugins add (Table, Figma link…, see NewFileKind). It replaces
 * Obsidian's New note button, which is hidden (⌘N and the command still work).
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
    for (const el of Array.from(document.querySelectorAll(`[${HIDDEN_ATTR}]`))) el.removeAttribute(HIDDEN_ATTR);
  }

  // ---- the button (private DOM; fails silently)

  private addButtons() {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("file-explorer")) {
      const bar = leaf.view.containerEl.querySelector(".nav-buttons-container");
      if (!bar || bar.querySelector(".odd-new-file-menu")) continue;
      const b = createDiv({ cls: "clickable-icon nav-action-button odd-new-file-menu" });
      setIcon(b, "file-plus-2");
      b.setAttribute("aria-label", "New note, table, canvas…");
      b.onclick = (e) => this.showMenu(e);
      newNoteButton(bar)?.setAttribute(HIDDEN_ATTR, "");
      bar.insertBefore(b, bar.firstChild);
      this.buttons.add(b);
    }
  }

  private showMenu(e: MouseEvent) {
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Note")
        .setIcon("square-pen")
        .onClick(() => this.newNote())
    );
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

  /** Obsidian's own New note (same name, template and title editing), in our place. */
  private newNote() {
    const commands = (this.plugin.app as unknown as { commands?: { executeCommandById?: (id: string) => boolean } })
      .commands;
    this.place.arm();
    if (commands?.executeCommandById?.("file-explorer:new-file")) return;
    void this.create(this.targetFolder(), "Untitled", "md", "");
  }

  private newTextFile(folder: TFolder) {
    new TextFileModal(this.plugin.app, (name, ext) => {
      void this.create(folder, name, ext, "").then((ok) => {
        if (ok && viewTypeForExtension(this.plugin.app, ext) === null) {
          new Notice(
            hasViewType(this.plugin.app, CODE_VIEW_TYPE)
              ? `Obsidian can't edit .${ext} files yet. Add “${ext}” in Settings → Odd Files → ` +
                  "File types to open as code, then restart Obsidian."
              : `Obsidian can't edit .${ext} files. Install Odd Files in Odd Manager to edit them here.`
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
      console.error("[odd-explorer] couldn't create a file", e);
      new Notice(`Couldn't create the file in ${folder.isRoot() ? "the vault" : `“${folder.name}”`}. Try again.`);
      return false;
    }
  }
}

/** Obsidian's New note button: by its English label, else the first of Obsidian's own buttons. */
function newNoteButton(bar: Element): HTMLElement | null {
  const own = Array.from(bar.querySelectorAll<HTMLElement>(".nav-action-button")).filter(
    (b) => !Array.from(b.classList).some((c) => c.startsWith("odd-"))
  );
  return own.find((b) => b.getAttribute("aria-label") === "New note") ?? (own.length >= 4 ? own[0]! : null);
}
