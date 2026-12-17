import { type NewFileKind, settingsFootnote, settingsHowItWorks, settingsIntro } from "@oddsidian/shared/obsidian";
import {
  type App,
  type TAbstractFile,
  TFile,
  TFolder,
  Notice,
  Plugin,
  PluginSettingTab,
  Vault,
  debounce,
  normalizePath
} from "obsidian";
import { linkPointsTo, rewriteTableLinks } from "./links";
import { type Table, newTable, parseTable, serializeTable } from "@oddsidian/shared/table";
import { TABLE_EXTENSION, TABLE_VIEW_TYPE, TableView } from "./view";

export default class TablePlugin extends Plugin {
  /** Bottom right: "12 rows · 4 columns" while a table is the active tab. */
  private status: HTMLElement | null = null;

  override async onload() {
    this.registerView(TABLE_VIEW_TYPE, (leaf) => {
      const view = new TableView(leaf);
      view.onRedraw = () => this.updateStatus();
      return view;
    });
    this.status = this.addStatusBarItem();
    this.status.addClass("odd-table-status");
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.updateStatus()));
    this.app.workspace.onLayoutReady(() => this.updateStatus());
    try {
      this.registerExtensions([TABLE_EXTENSION], TABLE_VIEW_TYPE);
    } catch {
      console.warn("[odd-table] .table is already handled by another plugin; skipping.");
    }
    this.registerHoverLinkSource(TABLE_VIEW_TYPE, { display: "Odd Tables", defaultMod: true });
    this.addSettingTab(new TableSettingTab(this.app, this));

    this.addCommand({
      id: "new-table",
      name: "New table",
      callback: () => void this.createTable(this.app.workspace.getActiveFile()?.parent ?? null)
    });
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => void this.onRename(file, oldPath)));
    // A linked note appeared or went away (also through a sync): update the dimmed links.
    for (const ev of ["create", "delete", "rename"] as const) {
      this.registerEvent(this.app.vault.on(ev as "create", () => this.refreshLinksSoon()));
    }
  }

  override onunload() {
    document.body.removeClass("odd-table-active");
  }

  /** Our count instead of Obsidian's word count (which means nothing for a table: hidden by CSS). */
  private updateStatus() {
    const view = this.app.workspace.getActiveViewOfType(TableView);
    const text = view?.summary() ?? "";
    this.status?.setText(text);
    this.status?.toggle(!!text);
    document.body.toggleClass("odd-table-active", !!view);
  }

  private readonly refreshLinksSoon = debounce(
    () => {
      for (const leaf of this.app.workspace.getLeavesOfType(TABLE_VIEW_TYPE)) {
        if (leaf.view instanceof TableView) leaf.view.refreshLinks();
      }
    },
    500,
    true
  );

  /** Odd Comments tells us when threads change: refresh the 💬 badges on cells. */
  commentsChanged() {
    for (const leaf of this.app.workspace.getLeavesOfType(TABLE_VIEW_TYPE)) {
      if (leaf.view instanceof TableView) leaf.view.decorateComments();
    }
  }

  /** Odd Explorer's "New…" menu. */
  newFileKinds(): NewFileKind[] {
    return [{ title: "Table", icon: "table", create: (folder) => void this.createTable(folder) }];
  }

  async createTable(folder: TFolder | null) {
    const parent = folder ?? this.app.vault.getRoot();
    const base = parent.isRoot() ? "" : `${parent.path}/`;
    let path = normalizePath(`${base}Untitled table.${TABLE_EXTENSION}`);
    for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) {
      path = normalizePath(`${base}Untitled table ${i}.${TABLE_EXTENSION}`);
    }
    try {
      const file = await this.app.vault.create(path, serializeTable(newTable()));
      await this.app.workspace.getLeaf(false).openFile(file);
    } catch (e) {
      console.error("[odd-table] couldn't create a table", e);
      new Notice(`Couldn't create the table in ${parent.isRoot() ? "the vault" : `“${parent.name}”`}. Try again.`);
    }
  }

  /**
   * Obsidian rewrites links in notes and canvases when a file or folder is renamed, but not in
   * other file types, so tables are fixed here. (A rename made by a teammate arrives through git
   * as already-fixed table files, since their Obsidian did the same.)
   */
  private async onRename(file: TAbstractFile, oldPath: string) {
    const moved: { file: TFile; oldPath: string }[] = [];
    if (file instanceof TFile) moved.push({ file, oldPath });
    else if (file instanceof TFolder) {
      Vault.recurseChildren(file, (f) => {
        if (f instanceof TFile) moved.push({ file: f, oldPath: oldPath + f.path.slice(file.path.length) });
      });
    }
    if (!moved.length) return;

    const tables = this.app.vault.getFiles().filter((f) => f.extension === TABLE_EXTENSION);
    for (const tableFile of tables) {
      const fix = (t: Table) =>
        rewriteTableLinks(t, (linkpath) => {
          // Still points at another existing file: leave it.
          const dest = this.app.metadataCache.getFirstLinkpathDest(linkpath, tableFile.path);
          if (dest && !moved.some((m) => m.file === dest)) return null;
          const hit = moved.find((m) => linkPointsTo(linkpath, m.oldPath));
          return hit ? this.app.metadataCache.fileToLinktext(hit.file, tableFile.path, true) : null;
        });

      const view = this.openView(tableFile);
      if (view) {
        view.applyEdit(fix);
        continue;
      }
      try {
        const raw = await this.app.vault.cachedRead(tableFile);
        if (!raw.includes("[")) continue;
        await this.app.vault.process(tableFile, (data) => {
          let t: Table;
          try {
            t = parseTable(data);
          } catch {
            return data; // damaged file: don't touch it
          }
          return fix(t) ? serializeTable(t) : data;
        });
      } catch (e) {
        console.warn(`[odd-table] couldn't update links in ${tableFile.path}`, e);
      }
    }
  }

  private openView(file: TFile): TableView | null {
    for (const leaf of this.app.workspace.getLeavesOfType(TABLE_VIEW_TYPE)) {
      if (leaf.view instanceof TableView && leaf.view.file === file) return leaf.view;
    }
    return null;
  }
}

/** Nothing to set: the tab only explains how tables work (README "Writing settings pages"). */
class TableSettingTab extends PluginSettingTab {
  override icon = "table";

  constructor(app: App, plugin: TablePlugin) {
    super(app, plugin);
  }

  override display() {
    const { containerEl: el } = this;
    el.empty();
    settingsIntro(
      el,
      "Odd Tables",
      "Lets you make small tables of text, links, checkboxes, tags and dates, each in its own file."
    );
    settingsHowItWorks(el, [
      ["New table", "The New… button at the top of the file list → Table."],
      ["Column types", "Text, long text, checkbox, tags and date. Click a column's name to change it."],
      ["Sort, filter and group", "Saved in the file, so the whole team sees the same view."]
    ]);
    settingsFootnote(el, "Works with Odd Comments, to comment on a cell (right-click it).");
  }
}
