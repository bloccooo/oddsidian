// What our file types look like inside something else: canvas cards, link hover previews and
// ![[x]] in notes. Deliberately small and read-only:
// - tables (.table, CSV, spreadsheets): the first rows as plain text cells;
// - code and text: the first lines, coloured; HTML also gets a Run button;
// - 3D models: a fixed card (no 3D engine on hover);
// - Figma links: their own card (../figma/embed.ts).
// Anything longer ends with faint placeholder rows and "N more rows · Open".
import { type App, Component, Keymap, type TFile, debounce, setIcon } from "obsidian";
import { type CellPreview, previewTableFile } from "@oddsidian/shared/table";
import { RESERVED_EXTENSIONS, languageForFile } from "../code/languages";
import { parserFor } from "../code/modes";
import { DocTokenizer, tokenClasses } from "../code/tokenize";
import { CODE_VIEW_TYPE } from "../code/view";
import { FigmaEmbed } from "../figma/embed";
import { HTML_VIEW_TYPE } from "../html/view";
import { formatBytes } from "../info/format";
import { MODEL_EXTENSIONS } from "../model/formats";
import { sheetSize, sheetToGrid } from "../sheet/grid";
import { readSheetHead } from "../sheet/read";
import { SHEET_DAMAGED, SHEET_EXTENSIONS } from "../sheet/view";
import { LFS_PLACEHOLDER, PlainError, describeProblem, isLfsPointer } from "../problems";
import { type EmbedCreator, registerEmbeds } from "./registry";
import { countTextTableRows, headLines, moreLabel } from "./text";

const ROWS = 8;
const COLUMNS = 8;
const LINES = 12;
/** Past these sizes a preview would be slow: show the card without content. */
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
/** Excel files are unzipped whole even for a few rows, on the main thread: keep it small. */
const MAX_SHEET_BYTES = 3 * 1024 * 1024;

const TABLE_EXTENSIONS = ["table", ...SHEET_EXTENSIONS];
const HTML_EXTENSIONS = ["html", "htm"];

/** Registers the previews for all our file types. Returns the cleanup, or null if Obsidian can't. */
export function registerPreviews(app: App, codeExtensions: string[]): (() => void) | null {
  const code = codeExtensions.filter(
    (e) => !RESERVED_EXTENSIONS.has(e) && !TABLE_EXTENSIONS.includes(e) && !MODEL_EXTENSIONS.includes(e)
  );
  const creator: EmbedCreator = (ctx, file) => {
    const a = ctx.app ?? app;
    const ext = file.extension.toLowerCase();
    if (ext === "figma") return new FigmaEmbed(a, ctx.containerEl, file);
    if (MODEL_EXTENSIONS.includes(ext)) return new ModelPreview(a, ctx.containerEl, file);
    if (TABLE_EXTENSIONS.includes(ext)) return new TablePreview(a, ctx.containerEl, file);
    return new CodePreview(a, ctx.containerEl, file);
  };
  return registerEmbeds(
    app,
    [...new Set(["figma", ...MODEL_EXTENSIONS, ...TABLE_EXTENSIONS, ...HTML_EXTENSIONS, ...code])],
    creator
  );
}

/** A button that doesn't also select the canvas card or move the cursor into the note's link. */
function button(parent: HTMLElement, text: string, icon: string | null, onClick: (e: MouseEvent) => void) {
  const b = parent.createEl("button", { cls: "odd-preview-button" });
  if (icon) setIcon(b.createSpan({ cls: "odd-preview-button-icon" }), icon);
  b.createSpan({ text });
  b.addEventListener("mousedown", (e) => e.stopPropagation());
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick(e);
  });
  return b;
}

abstract class FilePreview extends Component {
  constructor(
    protected readonly app: App,
    protected readonly containerEl: HTMLElement,
    protected readonly file: TFile
  ) {
    super();
  }

  override onload() {
    const reload = debounce(() => void this.loadFile(), 500, true);
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) reload();
      })
    );
  }

  /** Called by Obsidian once the preview is attached. */
  async loadFile() {
    const el = this.containerEl;
    el.empty();
    el.addClass("odd-preview");
    try {
      await this.render(el);
    } catch (e) {
      console.warn("[odd-files] couldn't preview", this.file.path, e);
      el.empty();
      this.head(el, "file");
      this.message(el, describeProblem(e, this.damaged).text);
    }
  }

  protected abstract render(el: HTMLElement): Promise<void>;

  /** What to say when the file can't be read (it may be damaged). */
  protected damaged = "No preview: this file can't be read. Open it to see more.";

  /** What clicking the name or Open does (Ctrl/Cmd-click: new tab). */
  protected open(e: MouseEvent) {
    void this.app.workspace.getLeaf(Keymap.isModEvent(e)).openFile(this.file);
  }

  protected head(el: HTMLElement, icon: string): HTMLElement {
    const head = el.createDiv({ cls: "odd-preview-head" });
    setIcon(head.createSpan({ cls: "odd-preview-icon" }), icon);
    const name = head.createEl("a", { cls: "odd-preview-name", text: this.file.name, href: "#" });
    name.addEventListener("mousedown", (e) => e.stopPropagation());
    name.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.open(e);
    });
    return head;
  }

  protected message(el: HTMLElement, text: string) {
    el.createDiv({ cls: "odd-preview-message", text });
  }

  /** Faint placeholder rows fading out, then "N more rows · Open". */
  protected more(el: HTMLElement, hidden: number, unit: "row" | "line", cells: number) {
    const more = el.createDiv({ cls: "odd-preview-more" });
    const skeleton = more.createDiv({ cls: `odd-preview-skeleton is-${unit}` });
    for (let r = 0; r < 2; r++) {
      const row = skeleton.createDiv({ cls: "odd-preview-skeleton-row" });
      for (let c = 0; c < Math.max(1, cells); c++) row.createSpan({ cls: "odd-preview-skeleton-bar" });
    }
    const foot = more.createDiv({ cls: "odd-preview-foot" });
    foot.createSpan({ text: moreLabel(hidden, unit) });
    button(foot, "Open", null, (e) => this.open(e));
  }
}

/** .table, CSV/TSV and spreadsheets: the first rows as plain, read-only text cells. */
class TablePreview extends FilePreview {
  protected override damaged = SHEET_DAMAGED;

  protected async render(el: HTMLElement) {
    this.head(el, this.file.extension === "table" ? "table" : "sheet");
    const big = this.file.stat.size > (this.isText() ? MAX_TEXT_BYTES : MAX_SHEET_BYTES);
    if (big) {
      this.message(el, `Too big to preview here (${formatBytes(this.file.stat.size)}).`);
      return;
    }
    const p = await this.read();
    if (p.rows.length === 0) {
      this.message(el, "This table is empty.");
      return;
    }
    const table = el.createDiv({ cls: "odd-preview-body" }).createEl("table", { cls: "odd-preview-table" });
    if (p.header) {
      const tr = table.createTHead().insertRow();
      for (const name of p.header) tr.createEl("th", { text: name });
    }
    const tbody = table.createTBody();
    const width = Math.max(p.header?.length ?? 0, ...p.rows.map((r) => r.length));
    for (const row of p.rows) {
      const tr = tbody.insertRow();
      for (let c = 0; c < width; c++) tr.createEl("td", { text: row[c] ?? "" });
    }
    if (p.totalRows > p.rows.length) this.more(el, p.totalRows - p.rows.length, "row", width);
  }

  private isText() {
    return !["xlsx", "xlsm", "xls", "ods"].includes(this.file.extension.toLowerCase());
  }

  private async read(): Promise<CellPreview> {
    const ext = this.file.extension.toLowerCase();
    if (ext === "table") return previewTableFile(await this.app.vault.cachedRead(this.file), ROWS, COLUMNS);
    const text = this.isText() ? await this.app.vault.cachedRead(this.file) : null;
    const data = text ?? (await this.app.vault.readBinary(this.file));
    if (isLfsPointer(data)) throw new PlainError(LFS_PLACEHOLDER);
    const book = readSheetHead(data, ext, ROWS);
    const ws = book.Sheets[book.SheetNames[0] ?? ""];
    if (!ws) return { header: null, rows: [], totalRows: 0, totalColumns: 0 };
    const grid = sheetToGrid(ws, ROWS, COLUMNS);
    const size = sheetSize(ws);
    return {
      header: null,
      rows: grid.rows.map((r) => r.map((c) => c?.text.replace(/\s*\n\s*/g, " ") ?? "")),
      totalRows: text !== null ? countTextTableRows(text) : size.rows,
      totalColumns: size.cols
    };
  }
}

/** Code and text: the first lines, coloured. HTML pages also get a Run button. */
class CodePreview extends FilePreview {
  private isHtml() {
    return HTML_EXTENSIONS.includes(this.file.extension.toLowerCase());
  }

  /** HTML opens as code from here (Run shows the page); everything else opens as usual. */
  protected override open(e: MouseEvent) {
    if (!this.isHtml()) return super.open(e);
    void this.app.workspace
      .getLeaf(Keymap.isModEvent(e))
      .setViewState({ type: CODE_VIEW_TYPE, state: { file: this.file.path }, active: true });
  }

  protected async render(el: HTMLElement) {
    const head = this.head(el, this.isHtml() ? "globe" : "file-code");
    if (this.isHtml()) {
      button(head, "Run", "play", (e) => {
        void this.app.workspace
          .getLeaf(Keymap.isModEvent(e))
          .setViewState({ type: HTML_VIEW_TYPE, state: { file: this.file.path }, active: true });
      }).addClass("mod-cta");
    }
    if (this.file.stat.size > MAX_TEXT_BYTES) {
      this.message(el, `Too big to preview here (${formatBytes(this.file.stat.size)}).`);
      return;
    }
    const { lines, total } = headLines(await this.app.vault.cachedRead(this.file), LINES);
    if (total === 0 || (total === 1 && lines[0]?.trim() === "")) {
      this.message(el, "This file is empty.");
      return;
    }
    const pre = el.createDiv({ cls: "odd-preview-body" }).createEl("pre", { cls: "odd-preview-code" });
    const language = languageForFile(this.file.name, this.file.extension);
    const tokens = language
      ? new DocTokenizer(parserFor(language)).lines((i) => lines[i] ?? "", 0, lines.length - 1)
      : [];
    lines.forEach((text, i) => {
      const line = pre.createDiv({ cls: "odd-preview-line" });
      let at = 0;
      for (const t of tokens[i]?.tokens ?? []) {
        if (t.from > at) line.appendText(text.slice(at, t.from));
        line.createSpan({ cls: tokenClasses(t.style), text: text.slice(t.from, t.to) });
        at = t.to;
      }
      line.appendText(at < text.length ? text.slice(at) : at === 0 ? " " : "");
    });
    if (total > lines.length) this.more(el, total - lines.length, "line", 1);
  }
}

/** 3D models: a fixed card (cube, name, format, size) and Open. Nothing heavy runs here. */
class ModelPreview extends FilePreview {
  protected async render(el: HTMLElement) {
    el.addClass("odd-preview-card");
    setIcon(el.createDiv({ cls: "odd-preview-card-icon" }), "box");
    el.createDiv({ cls: "odd-preview-card-name", text: this.file.basename });
    el.createDiv({
      cls: "odd-preview-card-meta",
      text: `3D model · ${this.file.extension.toUpperCase()} · ${formatBytes(this.file.stat.size)}`
    });
    button(el, "Open 3D view", "rotate-3d", (e) => this.open(e));
  }
}
