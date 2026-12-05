import { FileView, type Menu, Notice, type TFile, type WorkspaceLeaf, debounce } from "obsidian";
import type { WorkBook } from "xlsx";
import { CODE_VIEW_TYPE } from "../code/view";
import { LFS_PLACEHOLDER, PlainError, describeProblem, isLfsPointer } from "../problems";
import { askBigFile, nextFrame, openElsewhere, renderProblem } from "../ui";
import { convertToTables, tablesPluginOn } from "./convert";
import { type Grid, columnName, gridToTsv, sheetToGrid, truncationNote } from "./grid";
import { BINARY_EXTENSIONS, TEXT_TABLE_EXTENSIONS, isTextTable, readBinaryTable, readTextTable } from "./read";

/** Kept from the old odd-xlsx plugin: open tabs and Odd Explorer's rules still match. */
export const SHEET_VIEW_TYPE = "odd-xlsx";
export const SHEET_EXTENSIONS = [...BINARY_EXTENSIONS, ...TEXT_TABLE_EXTENSIONS];
/** Past this size, ask before opening: SheetJS reads the whole file at once and freezes the window. */
const ASK_BYTES = 20 * 1024 * 1024;
export const SHEET_DAMAGED =
  "This spreadsheet can't be read. It may be damaged, or saved in a format we can't open. Try opening it in its own app.";

/** Read-only spreadsheet preview: sheet tabs, Excel-like grid, selectable text. */
export class SheetView extends FileView {
  private book: WorkBook | null = null;
  private sheet = "";
  private grid: Grid | null = null;
  /** Bumped on every load, so a slow load that's been replaced is dropped. */
  private loadId = 0;
  /** A big file the person chose to open anyway (not asked again when it changes). */
  private openedBig: string | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  override getViewType() {
    return SHEET_VIEW_TYPE;
  }

  override getIcon() {
    return "sheet";
  }

  override getDisplayText() {
    return this.file?.name ?? "Spreadsheet";
  }

  override canAcceptExtension(extension: string) {
    return SHEET_EXTENSIONS.includes(extension);
  }

  override async onOpen() {
    this.contentEl.addClass("odd-sheet-view");
    const reload = debounce(() => void this.loadBook(), 500, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) reload();
      })
    );
  }

  /** The tab's ⋯ menu: copy the sheet shown; turn the file into Odd Tables tables (when that plugin is on). */
  override onPaneMenu(menu: Menu, source: string) {
    super.onPaneMenu(menu, source);
    menu.addItem((item) =>
      item
        .setTitle("Copy this sheet")
        .setIcon("copy")
        .setSection("action")
        .onClick(() => void this.copySheet())
    );
    const book = this.book;
    const file = this.file;
    if (book && file && tablesPluginOn(this.app)) {
      menu.addItem((item) =>
        item
          .setTitle("Convert to interactive table")
          .setIcon("table")
          .setSection("action")
          .onClick(() => convertToTables(this.app, file, book, this.visibleSheets()))
      );
    }
  }

  private textAction: HTMLElement | null = null;

  override async onLoadFile(file: TFile) {
    if (isTextTable(file.extension) && !this.textAction) {
      this.textAction = this.addAction("file-code", "Edit as text", () => {
        if (this.file) void this.leaf.setViewState({ type: CODE_VIEW_TYPE, state: { file: this.file.path } });
      });
    }
    await super.onLoadFile(file);
    this.sheet = "";
    await this.loadBook();
  }

  override async onUnloadFile(file: TFile) {
    this.loadId++;
    this.book = null;
    this.grid = null;
    this.textAction?.remove();
    this.textAction = null;
    this.contentEl.empty();
    await super.onUnloadFile(file);
  }

  private async loadBook() {
    const file = this.file;
    if (!file) return;
    const id = ++this.loadId;
    const el = this.contentEl;
    this.book = null;
    this.grid = null;
    el.empty();
    if (file.stat.size > ASK_BYTES && this.openedBig !== file.path) {
      askBigFile(el, this.app, file, "spreadsheet", () => {
        this.openedBig = file.path;
        void this.loadBook();
      });
      return;
    }
    el.createDiv({ cls: "odd-files-loading", text: "Opening the spreadsheet…" });
    try {
      const text = isTextTable(file.extension) ? await this.app.vault.read(file) : null;
      const data = text ?? (await this.app.vault.readBinary(file));
      if (isLfsPointer(data)) throw new PlainError(LFS_PLACEHOLDER);
      await nextFrame(); // show "Opening…" before SheetJS blocks the window
      if (id !== this.loadId) return;
      this.book = text !== null ? readTextTable(text, file.extension) : readBinaryTable(data as ArrayBuffer);
    } catch (e) {
      if (id !== this.loadId) return;
      console.error("[odd-files] couldn't read", file.path, e);
      el.empty();
      renderProblem(el, describeProblem(e, SHEET_DAMAGED), [openElsewhere(this.app, file)]);
      return;
    }
    if (id !== this.loadId) return;
    const visible = this.visibleSheets();
    if (!visible.includes(this.sheet)) this.sheet = visible[0] ?? "";
    this.render();
  }

  private visibleSheets(): string[] {
    const book = this.book;
    if (!book) return [];
    const meta = book.Workbook?.Sheets ?? [];
    return book.SheetNames.filter((_, i) => !meta[i]?.Hidden);
  }

  private render() {
    const el = this.contentEl;
    el.empty();
    const book = this.book;
    const ws = book?.Sheets[this.sheet];
    const scroller = el.createDiv({ cls: "odd-sheet-scroller" });
    if (!ws) {
      this.grid = null;
      scroller.createDiv({ cls: "odd-sheet-empty", text: "This spreadsheet is empty." });
    } else {
      this.grid = sheetToGrid(ws);
      renderGrid(scroller, this.grid);
    }

    const footer = el.createDiv({ cls: "odd-sheet-tabs" });
    for (const name of this.visibleSheets()) {
      const tab = footer.createEl("button", { cls: "odd-sheet-tab", text: name });
      if (name === this.sheet) tab.addClass("is-active");
      tab.onclick = () => {
        this.sheet = name;
        this.render();
      };
    }
    const note = this.grid && truncationNote(this.grid);
    if (note) footer.createSpan({ cls: "odd-sheet-note", text: note });
  }

  private async copySheet() {
    if (!this.grid) {
      new Notice("Nothing to copy: no sheet is shown.");
      return;
    }
    try {
      await navigator.clipboard.writeText(gridToTsv(this.grid));
      new Notice(`Copied “${this.sheet}”.`);
    } catch (e) {
      console.error("[odd-files] copy failed", e);
      new Notice("Couldn't copy the sheet.");
    }
  }
}

/** Width of columns with no text and no width in the file, and of the row-number column. */
const DEFAULT_COL_PX = 100;
const ROWNUM_COL_PX = 48;

function renderGrid(parent: HTMLElement, grid: Grid) {
  const table = parent.createEl("table", { cls: "odd-sheet-table" });
  const width = grid.rows[0]?.length ?? 0;
  const colgroup = table.createEl("colgroup");
  colgroup.createEl("col", { cls: "odd-sheet-rownum-col" }).style.width = `${ROWNUM_COL_PX}px`;
  // A fixed-layout table squeezes its columns to fit the pane unless it has its own width:
  // set it to the sum of the columns so wide sheets scroll sideways instead.
  let total = ROWNUM_COL_PX;
  for (let c = 0; c < width; c++) {
    const w = grid.colWidths[c] ?? DEFAULT_COL_PX;
    colgroup.createEl("col").style.width = `${w}px`;
    total += w;
  }
  table.style.width = `${total}px`;
  const head = table.createEl("thead").createEl("tr");
  head.createEl("th", { cls: "odd-sheet-corner" });
  for (let c = 0; c < width; c++) head.createEl("th", { text: columnName(grid.firstCol + c) });

  const body = table.createEl("tbody");
  grid.rows.forEach((row, i) => {
    const tr = body.createEl("tr");
    tr.createEl("th", { cls: "odd-sheet-rownum", text: String(grid.firstRow + i + 1) });
    for (const cell of row) {
      if (!cell) continue;
      const td = tr.createEl("td", { text: cell.text });
      if (cell.numeric) td.addClass("is-number");
      if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
      if (cell.colSpan > 1) td.colSpan = cell.colSpan;
    }
  });
}
