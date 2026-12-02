import { FileView, Notice, type TFile, type WorkspaceLeaf, debounce } from "obsidian";
import type { WorkBook } from "xlsx";
import { CODE_VIEW_TYPE } from "../code/view";
import { type Grid, MAX_ROWS, columnName, gridToTsv, sheetToGrid } from "./grid";
import { BINARY_EXTENSIONS, TEXT_TABLE_EXTENSIONS, isTextTable, readBinaryTable, readTextTable } from "./read";

/** Kept from the old odd-xlsx plugin: open tabs and Odd Explorer's rules still match. */
export const SHEET_VIEW_TYPE = "odd-xlsx";
export const SHEET_EXTENSIONS = [...BINARY_EXTENSIONS, ...TEXT_TABLE_EXTENSIONS];

/** Read-only spreadsheet preview: sheet tabs, Excel-like grid, selectable text. */
export class SheetView extends FileView {
  private book: WorkBook | null = null;
  private sheet = "";
  private grid: Grid | null = null;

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
    this.addAction("copy", "Copy this sheet (paste into a note or spreadsheet)", () => void this.copySheet());
    const reload = debounce(() => void this.loadBook(), 500, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) reload();
      })
    );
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
    try {
      this.book = isTextTable(file.extension)
        ? readTextTable(await this.app.vault.read(file), file.extension)
        : readBinaryTable(await this.app.vault.readBinary(file));
    } catch (e) {
      this.book = null;
      this.contentEl.empty();
      this.contentEl.createDiv({
        cls: "odd-sheet-error",
        text: `Couldn't read this spreadsheet: ${e instanceof Error ? e.message : String(e)}`
      });
      return;
    }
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
    if (this.grid?.truncated) {
      footer.createSpan({
        cls: "odd-sheet-note",
        text: `Showing the first ${MAX_ROWS.toLocaleString()} of ${this.grid.totalRows.toLocaleString()} rows.`
      });
    }
  }

  private async copySheet() {
    if (!this.grid) return;
    await navigator.clipboard.writeText(gridToTsv(this.grid));
    new Notice(`Copied “${this.sheet}”.`);
  }
}

function renderGrid(parent: HTMLElement, grid: Grid) {
  const table = parent.createEl("table", { cls: "odd-sheet-table" });
  const width = grid.rows[0]?.length ?? 0;
  const colgroup = table.createEl("colgroup");
  colgroup.createEl("col", { cls: "odd-sheet-rownum-col" });
  for (let c = 0; c < width; c++) {
    const col = colgroup.createEl("col");
    const w = grid.colWidths[c];
    if (w) col.style.width = `${w}px`;
  }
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
