import { FileSystemAdapter, Notice, type Menu, type TAbstractFile } from "obsidian";
import type ExplorerPlugin from "../main";

/** Private bits of a menu used to swap Obsidian's "Copy path" submenu (guarded). */
interface MenuPrivate {
  items?: unknown[];
}
interface MenuItemPrivate {
  dom?: HTMLElement;
  titleEl?: HTMLElement;
  submenu?: unknown;
  section?: string;
}

/** Obsidian's own "Copy path" item, the one that opens a submenu. */
const CORE_TITLE = "Copy path";

/**
 * Right-click a file or folder: "Copy path" (full path on this computer) and "Copy path rel"
 * (path inside the vault) right in the menu, instead of Obsidian's "Copy path" submenu.
 */
export class CopyPathItems {
  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.plugin.registerEvent(
      app.workspace.on("file-menu", (menu, file) => {
        const section = coreItem(menu)?.section ?? "info";
        const adapter = app.vault.adapter;
        if (adapter instanceof FileSystemAdapter) {
          menu.addItem((item) =>
            item
              .setTitle("Copy path")
              .setIcon("copy")
              .setSection(section)
              .onClick(() => void copy(adapter.getFullPath(pathOf(file))))
          );
        }
        menu.addItem((item) =>
          item
            .setTitle("Copy path rel")
            .setIcon("copy")
            .setSection(section)
            .onClick(() => void copy(pathOf(file)))
        );
        // Obsidian may add its submenu before or after this runs: remove it in both cases.
        removeCoreItem(menu);
        queueMicrotask(() => removeCoreItem(menu));
      })
    );
  }
}

/** The vault root's path is "/": inside the vault that's an empty path. */
function pathOf(file: TAbstractFile): string {
  return file.path === "/" ? "" : file.path;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    new Notice("Path copied.");
  } catch {
    new Notice("Couldn't copy the path.");
  }
}

function coreItem(menu: Menu): MenuItemPrivate | undefined {
  const items = (menu as unknown as MenuPrivate).items;
  if (!Array.isArray(items)) return undefined;
  return (items as MenuItemPrivate[]).find((item) => item.submenu && item.titleEl?.textContent?.trim() === CORE_TITLE);
}

function removeCoreItem(menu: Menu) {
  const items = (menu as unknown as MenuPrivate).items;
  const item = coreItem(menu);
  if (!items || !item) return;
  items.splice(items.indexOf(item), 1);
  item.dom?.remove();
}
