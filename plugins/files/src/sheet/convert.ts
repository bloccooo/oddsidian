// "Convert to interactive table": the spreadsheet's sheets become Odd Tables files next to it.
// The original file is kept. Only offered when Odd Tables is on (otherwise nothing can open them).
import { serializeTable } from "@oddsidian/shared/table";
import { type App, Modal, Notice, Setting, type TFile, normalizePath } from "obsidian";
import type { WorkBook } from "xlsx";
import { BIG_TABLE_ROWS, sheetRowCount, sheetToTable, tableFileName } from "./to-table";

const TABLE_PLUGIN_ID = "odd-table";
const TABLE_EXTENSION = "table";

/** Odd Tables is installed and on. Private plugin registry, guarded. */
export function tablesPluginOn(app: App): boolean {
  const plugins = (app as unknown as { plugins?: { plugins?: Record<string, unknown> } }).plugins?.plugins;
  return !!plugins?.[TABLE_PLUGIN_ID];
}

/** Asks how to convert (first row as names, warnings about several sheets and big sheets), then does it. Empty sheets are skipped. */
export function convertToTables(app: App, file: TFile, book: WorkBook, sheets: string[]) {
  const filled = sheets.filter((sheet) => book.Sheets[sheet] && sheetRowCount(book.Sheets[sheet]) > 0);
  if (filled.length === 0) new Notice("This spreadsheet is empty: there's nothing to convert.");
  else new ConvertModal(app, file, book, filled).open();
}

class ConvertModal extends Modal {
  private firstRowIsHeader = true;

  constructor(
    app: App,
    private readonly file: TFile,
    private readonly book: WorkBook,
    private readonly sheets: string[]
  ) {
    super(app);
  }

  override onOpen() {
    const { contentEl } = this;
    const several = this.sheets.length > 1;
    this.setTitle("Convert to interactive table");

    contentEl.createEl("p", {
      text: several
        ? `This file has ${this.sheets.length} sheets: each one becomes its own table, next to “${this.file.name}”.`
        : `A table you can edit, sort and filter is created next to “${this.file.name}”.`
    });
    if (several) {
      const list = contentEl.createEl("ul");
      for (const sheet of this.sheets) list.createEl("li", { text: `${this.targetName(sheet)}.${TABLE_EXTENSION}` });
    }

    const big = this.sheets
      .map((sheet) => ({ sheet, rows: sheetRowCount(this.book.Sheets[sheet]!) }))
      .filter((s) => s.rows > BIG_TABLE_ROWS);
    if (big.length) {
      const rows = big.map((s) =>
        several ? `${s.rows.toLocaleString()} rows in “${s.sheet}”` : `${s.rows.toLocaleString()} rows`
      );
      contentEl.createEl("p", {
        cls: "mod-warning",
        text: `This is a lot for an interactive table (${rows.join(", ")}): it may be slow to open and edit.`
      });
    }

    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: `The original file stays as it is. Formulas become their results; colours and formatting aren't kept.`
    });

    new Setting(contentEl)
      .setName("First row is column names")
      .setDesc("Turn off if the first row is data: columns are then named A, B, C…")
      .addToggle((t) => t.setValue(this.firstRowIsHeader).onChange((v) => (this.firstRowIsHeader = v)));

    new Setting(contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(several ? `Create ${this.sheets.length} tables` : "Create table")
          .setCta()
          .onClick(() => {
            this.close();
            void this.convert();
          })
      );
  }

  override onClose() {
    this.contentEl.empty();
  }

  private targetName(sheet: string): string {
    return tableFileName(this.file.basename, this.sheets.length > 1 ? sheet : null);
  }

  private async convert() {
    const folder = this.file.parent?.isRoot() === false ? `${this.file.parent.path}/` : "";
    const created: TFile[] = [];
    try {
      for (const sheet of this.sheets) {
        const table = sheetToTable(this.book.Sheets[sheet]!, this.firstRowIsHeader);
        const name = this.targetName(sheet);
        let path = normalizePath(`${folder}${name}.${TABLE_EXTENSION}`);
        for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) {
          path = normalizePath(`${folder}${name} ${i}.${TABLE_EXTENSION}`);
        }
        created.push(await this.app.vault.create(path, serializeTable(table)));
      }
    } catch (e) {
      console.error("[odd-files] couldn't convert to a table", this.file.path, e);
      new Notice(
        created.length
          ? `Only ${created.length} of ${this.sheets.length} tables could be created.`
          : "Couldn't create the table. Try again."
      );
    }
    if (created.length > 1) new Notice(`Created ${created.length} tables next to “${this.file.name}”.`);
    if (created[0]) await this.app.workspace.getLeaf("tab").openFile(created[0]);
  }
}
