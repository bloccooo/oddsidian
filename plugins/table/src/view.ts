import { CODE_VIEW_TYPE } from "@oddsidian/shared";
import {
  type App,
  type HoverParent,
  type HoverPopover,
  Keymap,
  Notice,
  Platform,
  Scope,
  TextFileView,
  type WorkspaceLeaf,
  parseLinktext,
  setIcon
} from "obsidian";
import { pluginMethod } from "@oddsidian/shared/obsidian";
import {
  type CellValue,
  type Column,
  type ColumnType,
  type Inline,
  type Row,
  type Table,
  TableFormatError,
  addRow,
  emptyTable,
  findColumn,
  findRow,
  insertColumn,
  linesOf,
  makeColumn,
  moveColumn,
  moveRow,
  newTable,
  parseInline,
  parseTable,
  serializeTable,
  setCell
} from "@oddsidian/shared/table";
import { type EditStart, type Editing, editDate, editLongText, editText } from "./cell-editors";
import { type CellRange, clearCells, copyText, isManyCells, parseTsv, pasteCells, rangeBetween } from "./clipboard";
import { type RememberedTags, openColumnPopover } from "./column-popover";
import { type MenuHost, columnMenu, groupLabel, groupMenu, rowMenu, selectionMenu } from "./menus";
import { type CellRef, cellKey, neighbour } from "./navigation";
import { closePopover, justClosed } from "./popover";
import { type Arranged, type RowGroup, arrange, moveToGroup } from "./query";
import { openReplacePopover } from "./replace-popover";
import { openFilterPopover, openSortPopover } from "./rules-popovers";
import { TagPicker, type TagPickerHost } from "./tag-picker";
import { TYPE_ICONS, TYPE_LABELS, createPill, formatDate } from "./ui";

export const TABLE_VIEW_TYPE = "odd-table";
export const TABLE_EXTENSION = "table";

const DEFAULT_WIDTHS: Record<ColumnType, number> = { text: 220, longtext: 260, checkbox: 100, tags: 200, date: 140 };
const MIN_WIDTH = 60;
/** A row's usual height (matches the CSS); dragging it to this or less goes back to normal. */
const ROW_HEIGHT = 34;
/** Wrapped text: line height and the space above and below it, plus the row's border (matches the CSS). */
const TEXT_LINE = 20;
const TEXT_PADDING = 14;
/** Undo steps kept (each is a copy of the whole table). */
const MAX_UNDO = 200;
/** A mouse-up this soon after resizing a column is the end of the drag, not a click on the header. */
const AFTER_RESIZE_MS = 300;
/** How long a cell flashes when a comment shows it (matches the CSS animation). */
const FLASH_MS = 1600;
const HANDLE_WIDTH = 40;
/** Web, mail and Obsidian links are clickable; other schemes (javascript:, file:…) aren't. */
const SAFE_LINK = /^(https?|mailto|obsidian):/i;
const ADD_WIDTH = 44;

/** Odd Comments' public methods (optional plugin). */
type CellThreads = (path: string) => { id: string; row: string; col: string }[];
type OpenThread = (id: string) => void;

type Drag = { kind: "row"; id: string; group: string } | { kind: "col"; id: string };

/** A .table file: an editable table with sort, filter and group, saved as one JSON line per row. */
export class TableView extends TextFileView implements HoverParent {
  hoverPopover: HoverPopover | null = null;
  table: Table = emptyTable();
  private raw = "";
  private error: string | null = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private editing: Editing | null = null;
  private collapsed = new Set<string>();
  private cellEls = new Map<string, HTMLTableCellElement>();
  private rowEls = new Map<string, HTMLTableRowElement>();
  private drag: Drag | null = null;
  private scroller: HTMLElement | null = null;
  private resizedAt = 0;
  /** Row ids in the order shown (collapsed groups left out), for Enter / Tab moves and row numbers. */
  private order: string[] = [];
  /** The file changed on disk (a teammate's edit, a pull) while a cell was being edited: loaded when the edit ends. */
  private pendingData: string | null = null;
  private readonly host = this.makeHost();
  /** `table` was reloaded from disk but not redrawn yet (only the edited cell would have been). */
  private stale = false;
  /** Undo steps were dropped because the file changed on disk: say so on the next ⌘Z. */
  private historyLost = false;
  /** Selected cells: from the cell last clicked (`anchor`) to the one Shift+clicked (`focus`). */
  private selection: { anchor: CellRef; focus: CellRef } | null = null;
  /** A tags column's list, kept when its type is changed, for when it's changed back (this session). */
  readonly rememberedTags = new Map<string, RememberedTags>();
  /** Called after every redraw (the plugin's status bar count). */
  onRedraw: (() => void) | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
    this.scope.register(["Mod"], "z", (e) => this.onUndoKey(e, false));
    this.scope.register(["Mod", "Shift"], "z", (e) => this.onUndoKey(e, true));
    this.scope.register(["Mod"], "c", () => this.onCopyKey());
    this.scope.register(["Mod"], "v", () => this.onPasteKey());
    this.scope.register([], "Escape", () => this.onEscapeKey());
    this.scope.register([], "Enter", (e) => this.onEnterKey(e));
    this.scope.register([], "Backspace", (e) => this.onClearKey(e));
    this.scope.register([], "Delete", (e) => this.onClearKey(e));
  }

  override getViewType() {
    return TABLE_VIEW_TYPE;
  }

  override getIcon() {
    return "table";
  }

  override getDisplayText() {
    return this.file?.basename ?? "Table";
  }

  override canAcceptExtension(extension: string) {
    return extension === TABLE_EXTENSION;
  }

  override async onOpen() {
    this.contentEl.addClass("odd-table-view");
    this.registerDomEvent(this.contentEl, "click", (e) => this.onLinkClick(e));
    this.registerDomEvent(this.contentEl, "mouseover", (e) => this.onLinkHover(e));
    // Several cells copied, pasted while typing in a cell: fill the cells instead.
    this.registerDomEvent(this.contentEl, "paste", (e) => this.onPasteInCell(e), true);
    // Typing on a selected cell edits it, replacing its text (like a spreadsheet).
    this.registerDomEvent(this.contentEl.ownerDocument, "keydown", (e) => this.onTypeKey(e));
    // A click outside the cells forgets the selection.
    this.registerDomEvent(this.contentEl, "mousedown", (e) => {
      if (!(e.target as HTMLElement).closest("td.odd-table-cell")) this.select(null);
    });
  }

  override async onClose() {
    this.finishEditing(true);
    closePopover();
    await super.onClose();
  }

  override async onUnloadFile(file: Parameters<TextFileView["onUnloadFile"]>[0]) {
    this.finishEditing(true);
    closePopover();
    await super.onUnloadFile(file);
  }

  // ---------- file data ----------

  override getViewData(): string {
    return this.error ? this.raw : serializeTable(this.table);
  }

  override setViewData(data: string, clear: boolean) {
    if (clear) {
      this.undoStack = [];
      this.redoStack = [];
      this.historyLost = false;
      this.collapsed.clear();
      this.scroller = null;
      this.pendingData = null;
      this.selection = null;
      this.rememberedTags.clear();
    } else if (!this.error && data === serializeTable(this.table)) {
      return;
    } else if (this.editing) {
      // Redrawing now would throw away what's being typed: wait for the edit to end.
      this.pendingData = data;
      return;
    }
    if (!clear) this.forgetHistory();
    this.parseData(data);
    this.render();
  }

  /**
   * The file changed on disk (a teammate's edit, a sync). Undo steps are copies of the whole
   * table, so undoing one now would quietly bring back the old table and erase their change.
   */
  private forgetHistory() {
    if (!this.undoStack.length && !this.redoStack.length) return;
    this.undoStack = [];
    this.redoStack = [];
    this.historyLost = true;
  }

  private parseData(data: string) {
    this.raw = data;
    try {
      this.table = data.trim() ? parseTable(data) : newTable();
      this.error = null;
    } catch (e) {
      console.warn(`[odd-table] couldn't read ${this.file?.path ?? "a table"}`, e);
      this.error =
        e instanceof TableFormatError ? e.message : "This table can't be read. Open it as text to see what's wrong.";
    }
  }

  override clear() {
    this.editing = null;
    this.pendingData = null;
    this.stale = false;
    closePopover();
    this.table = emptyTable();
    this.raw = "";
    this.error = null;
  }

  /** Columns drawn: the one the rows are grouped by is left out (each group's title shows its value). */
  private shownColumns(): Column[] {
    const group = this.table.view.group;
    return this.table.columns.filter((c) => c.id !== group);
  }

  /** Every edit goes through here: one undo step, saved, redrawn. */
  private change(fn: () => void, render = true) {
    if (this.error) return;
    const before = serializeTable(this.table);
    fn();
    if (serializeTable(this.table) !== before) {
      this.undoStack.push(before);
      if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
      this.redoStack = [];
      this.requestSave();
    }
    if (render) this.render();
  }

  /** For the column panel: one undoable edit, saved and redrawn. */
  edit(fn: () => void) {
    this.change(fn);
  }

  /**
   * For the plugin's rename handler: fix links in the open table (an undoable edit). `fn` returns
   * whether it changed anything; tables it doesn't touch aren't redrawn, so typing goes on.
   */
  applyEdit(fn: (t: Table) => boolean) {
    if (this.error || !fn(structuredClone(this.table))) return;
    this.finishEditing(true); // save what's being typed first: redrawing would drop it
    this.change(() => fn(this.table));
  }

  private onUndoKey(_e: KeyboardEvent, redo: boolean) {
    const active = this.contentEl.ownerDocument.activeElement;
    // Inside a text field, Cmd/Ctrl+Z undoes typing, as usual.
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) return true;
    if (redo) this.redo();
    else this.undo();
    return false;
  }

  undo() {
    const prev = this.undoStack.pop();
    if (prev === undefined) {
      if (this.historyLost) new Notice("The table changed on another computer, so earlier steps can't be undone.");
      this.historyLost = false;
      return;
    }
    this.redoStack.push(serializeTable(this.table));
    this.restore(prev);
  }

  redo() {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(serializeTable(this.table));
    this.restore(next);
  }

  private restore(data: string) {
    this.finishEditing(false);
    closePopover();
    this.table = parseTable(data);
    this.requestSave();
    this.render();
  }

  // ---------- links ----------

  private linkEl(e: Event): HTMLElement | null {
    const a = (e.target as HTMLElement | null)?.closest?.("a.internal-link");
    return a instanceof HTMLElement ? a : null;
  }

  private onLinkClick(e: MouseEvent) {
    const a = this.linkEl(e);
    if (!a || !this.file) return;
    e.preventDefault();
    e.stopPropagation();
    void this.app.workspace.openLinkText(a.dataset.href ?? "", this.file.path, Keymap.isModEvent(e));
  }

  private onLinkHover(e: MouseEvent) {
    const a = this.linkEl(e);
    if (!a || !this.file) return;
    this.app.workspace.trigger("hover-link", {
      event: e,
      source: TABLE_VIEW_TYPE,
      hoverParent: this,
      targetEl: a,
      linktext: a.dataset.href ?? "",
      sourcePath: this.file.path
    });
  }

  private renderInline(parent: HTMLElement, nodes: Inline[]) {
    const source = this.file?.path ?? "";
    for (const n of nodes) {
      switch (n.k) {
        case "text":
          parent.appendText(n.s);
          break;
        case "bold":
          this.renderInline(parent.createEl("strong"), n.c);
          break;
        case "italic":
          this.renderInline(parent.createEl("em"), n.c);
          break;
        case "break":
          parent.createEl("br");
          break;
        case "wikilink":
          this.internalLink(parent, n.target, n.label, source);
          break;
        case "link":
          if (/^[a-z][a-z0-9+.-]*:/i.test(n.href) && !SAFE_LINK.test(n.href)) {
            parent.appendText(n.label); // javascript:, file:… stay plain text
          } else if (/^[a-z][a-z0-9+.-]*:/i.test(n.href)) {
            parent.createEl("a", {
              cls: "external-link",
              text: n.label,
              href: n.href,
              attr: { target: "_blank", rel: "noopener" }
            });
          } else {
            let href = n.href;
            try {
              href = decodeURI(href);
            } catch {
              // keep as written
            }
            this.internalLink(parent, href, n.label, source);
          }
          break;
      }
    }
  }

  private internalLink(parent: HTMLElement, target: string, label: string, source: string) {
    const a = parent.createEl("a", { cls: "internal-link", text: label, href: target });
    a.dataset.href = target;
    a.toggleClass("is-unresolved", !this.linkResolves(target, source));
  }

  private linkResolves(target: string, source: string): boolean {
    const path = parseLinktext(target).path;
    return !path || !!this.app.metadataCache.getFirstLinkpathDest(path, source);
  }

  /** Files were added, deleted or renamed: dim the links that now point nowhere, and undim the rest. */
  refreshLinks() {
    const source = this.file?.path ?? "";
    for (const a of Array.from(this.contentEl.querySelectorAll<HTMLElement>("a.internal-link"))) {
      a.toggleClass("is-unresolved", !this.linkResolves(a.dataset.href ?? "", source));
    }
  }

  // ---------- drawing ----------

  render() {
    this.finishEditing(false);
    this.stale = false;
    closePopover("cell");
    const el = this.contentEl;
    const top = this.scroller?.scrollTop ?? 0;
    const left = this.scroller?.scrollLeft ?? 0;
    el.empty();
    this.cellEls.clear();
    this.rowEls.clear();
    this.order = [];
    if (this.error) {
      this.scroller = null;
      this.renderError(el, this.error);
      this.onRedraw?.();
      return;
    }
    const arranged = arrange(this.table);
    this.renderToolbar(el.createDiv({ cls: "odd-table-toolbar" }), arranged);
    this.scroller = el.createDiv({ cls: "odd-table-scroller" });
    this.renderTable(this.scroller, arranged);
    this.renderEmptyHint(this.scroller, arranged);
    this.fitRows();
    this.decorateComments();
    // A selection in a column that's now hidden (grouped by it) is dropped.
    const sel = this.selection;
    if (
      sel &&
      (!this.cellEls.has(cellKey(sel.anchor.row, sel.anchor.col)) ||
        !this.cellEls.has(cellKey(sel.focus.row, sel.focus.col)))
    ) {
      this.selection = null;
    }
    this.paintSelection();
    this.scroller.scrollTop = top;
    this.scroller.scrollLeft = left;
    this.onRedraw?.();
  }

  /** "12 rows · 4 columns" (all rows, filtered or not), for the status bar. */
  summary(): string {
    if (this.error) return "";
    const n = (k: number, word: string) => `${k} ${word}${k === 1 ? "" : "s"}`;
    return `${n(this.table.rows.length, "row")} · ${n(this.table.columns.length, "column")}`;
  }

  private renderError(el: HTMLElement, message: string) {
    const box = el.createDiv({ cls: "odd-table-error" });
    box.createDiv({ cls: "odd-table-error-title", text: "This table can't be shown" });
    box.createDiv({ cls: "odd-table-error-text", text: message });
    if (hasViewType(this.app, CODE_VIEW_TYPE)) {
      const btn = box.createEl("button", { text: "Open as text" });
      btn.onclick = () => {
        if (this.file) void this.leaf.setViewState({ type: CODE_VIEW_TYPE, state: { file: this.file.path } });
      };
    } else {
      box.createDiv({
        cls: "odd-table-error-text",
        text: "To open it as text and fix it here, install Odd Files in Odd Manager."
      });
    }
  }

  private widthOf(col: Column) {
    return this.table.view.widths[col.id] ?? DEFAULT_WIDTHS[col.type];
  }

  private renderToolbar(bar: HTMLElement, a: Arranged) {
    const v = this.table.view;
    const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
    bar.createDiv({
      cls: "odd-table-count",
      text: a.shown === a.total ? rows(a.total) : `${a.shown} of ${rows(a.total)}`
    });
    const name = (id: string | null | undefined) => findColumn(this.table, id)?.name || "Untitled";
    const tool = (kind: string, icon: string, label: string, active: boolean, open: (el: HTMLElement) => void) => {
      const b = bar.createDiv({ cls: "odd-table-tool" });
      b.dataset.kind = kind;
      b.toggleClass("is-active", active);
      setIcon(b.createSpan({ cls: "odd-table-tool-icon" }), icon);
      b.createSpan({ text: label });
      b.addEventListener("click", () => {
        if (!justClosed(kind)) open(b);
      });
    };
    const sortLabel = !v.sort.length
      ? "Sort"
      : v.sort.length === 1
        ? `Sorted by ${name(v.sort[0]?.col)}`
        : `Sorted by ${v.sort.length} columns`;
    tool("sort", "arrow-up-down", sortLabel, v.sort.length > 0, (b) => openSortPopover(this.host, b));
    const filterLabel = !v.filter.length
      ? "Filter"
      : `${v.filter.length} ${v.filter.length === 1 ? "filter" : "filters"}`;
    tool("filter", "filter", filterLabel, v.filter.length > 0, (b) => openFilterPopover(this.host, b));
    tool("group", "layers", v.group ? `Grouped by ${name(v.group)}` : "Group", !!v.group, (b) =>
      groupMenu(this.host, b)
    );
  }

  private renderTable(parent: HTMLElement, a: Arranged) {
    const cols = this.shownColumns();
    const table = parent.createEl("table", { cls: "odd-table" });
    const colgroup = table.createEl("colgroup");
    colgroup.createEl("col").style.width = `${HANDLE_WIDTH}px`;
    const colEls = cols.map((c) => {
      const el = colgroup.createEl("col");
      el.style.width = `${this.widthOf(c)}px`;
      return el;
    });
    colgroup.createEl("col").style.width = `${ADD_WIDTH}px`;
    const total = HANDLE_WIDTH + ADD_WIDTH + cols.reduce((s, c) => s + this.widthOf(c), 0);
    table.style.width = `${total}px`;

    const head = table.createEl("thead").createEl("tr");
    head.createEl("th", { cls: "odd-table-corner" });
    cols.forEach((col, i) => this.renderHeader(head, col, colEls[i]!, table));
    const addTh = head.createEl("th", { cls: "odd-table-add-col" });
    const addBtn = addTh.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Add a column" } });
    setIcon(addBtn, "plus");
    addBtn.onclick = () => this.newColumn(this.table.columns.length);

    const span = String(cols.length + 2);
    a.groups.forEach((g, gi) => {
      const body = table.createEl("tbody");
      if (a.grouped) {
        const td = body.createEl("tr", { cls: "odd-table-group" }).createEl("td", { attr: { colspan: span } });
        const inner = td.createDiv({ cls: "odd-table-group-inner" });
        const collapsed = this.collapsed.has(g.key);
        setIcon(inner.createSpan({ cls: "odd-table-group-chevron" }), collapsed ? "chevron-right" : "chevron-down");
        if (g.color) createPill(inner, { name: g.label, color: g.color });
        else {
          inner.createSpan({ cls: "odd-table-group-label", text: groupLabel(a.grouped, g) });
        }
        inner.createSpan({ cls: "odd-table-group-count", text: String(g.rows.length) });
        inner.onclick = () => {
          if (collapsed) this.collapsed.delete(g.key);
          else this.collapsed.add(g.key);
          this.render();
        };
        this.dropIntoGroup(td.parentElement!, g);
        if (collapsed) return;
      }
      for (const row of g.rows) this.renderRow(body, row, g);
      if (a.grouped || gi === a.groups.length - 1) {
        const td = body.createEl("tr", { cls: "odd-table-new-row" }).createEl("td", { attr: { colspan: span } });
        const inner = td.createDiv({ cls: "odd-table-new-row-inner" });
        setIcon(inner.createSpan({ cls: "odd-table-new-row-icon" }), "plus");
        inner.createSpan({ text: "New row" });
        inner.onclick = () => this.insertRow(this.table.rows.length, g);
      }
    });
  }

  /** A line under the table when it shows nothing: no columns yet, or every row filtered out. */
  private renderEmptyHint(parent: HTMLElement, a: Arranged) {
    if (!this.table.columns.length) {
      parent.createDiv({ cls: "odd-table-empty", text: "No columns yet: press + to add one." });
    } else if (a.total > 0 && a.shown === 0 && this.table.view.filter.length) {
      const hint = parent.createDiv({ cls: "odd-table-empty", text: "No rows match the filters. " });
      hint.createEl("a", { text: "Clear filters", href: "#" }).onclick = (e) => {
        e.preventDefault();
        this.change(() => (this.table.view.filter = []));
      };
    }
  }

  private renderHeader(tr: HTMLElement, col: Column, colEl: HTMLElement, table: HTMLElement) {
    const th = tr.createEl("th", { cls: "odd-table-th" });
    th.dataset.col = col.id;
    const inner = th.createDiv({ cls: "odd-table-th-inner" });
    const icon = inner.createSpan({ cls: "odd-table-th-icon", attr: { "aria-label": TYPE_LABELS[col.type] } });
    setIcon(icon, TYPE_ICONS[col.type]);
    inner.createSpan({ cls: "odd-table-th-name", text: col.name || "Untitled" });
    const sort = this.table.view.sort.find((s) => s.col === col.id);
    if (sort) setIcon(inner.createSpan({ cls: "odd-table-th-sort" }), sort.desc ? "arrow-down" : "arrow-up");
    const more = inner.createSpan({
      cls: "odd-table-th-more",
      attr: { "aria-label": "Sort, filter, insert, delete…" }
    });
    setIcon(more, "more-horizontal");

    // The header (name or icon): name, type and tags. The ⋯ button: sort, filter, group, insert, delete.
    th.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      if (target.closest(".odd-table-resizer") || Date.now() - this.resizedAt < AFTER_RESIZE_MS) return;
      if (target.closest(".odd-table-th-more")) columnMenu(this.host, col, more);
      else openColumnPopover(this, icon, col.id);
    });
    th.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      columnMenu(this.host, col, th);
    });

    const handle = th.createDiv({ cls: "odd-table-resizer" });
    handle.addEventListener("mousedown", (e) => this.startResize(e, col, colEl, table, th));
    handle.addEventListener("click", (e) => e.stopPropagation());
    handle.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      this.change(() => delete this.table.view.widths[col.id]);
    });

    th.draggable = true;
    th.addEventListener("dragstart", (e) => {
      this.drag = { kind: "col", id: col.id };
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", col.name);
      }
      th.addClass("is-dragging");
    });
    th.addEventListener("dragover", (e) => {
      if (this.drag?.kind !== "col" || this.drag.id === col.id) return;
      e.preventDefault();
      const r = th.getBoundingClientRect();
      this.clearDropMarks();
      th.addClass(e.clientX > r.left + r.width / 2 ? "is-drop-after" : "is-drop-before");
    });
    th.addEventListener("drop", (e) => {
      const d = this.drag;
      if (d?.kind !== "col") return;
      e.preventDefault();
      const after = th.hasClass("is-drop-after");
      this.drag = null;
      this.change(() => moveColumn(this.table, d.id, col.id, after));
    });
    th.addEventListener("dragend", () => {
      this.drag = null;
      th.removeClass("is-dragging");
      this.clearDropMarks();
    });
  }

  private startResize(e: MouseEvent, col: Column, colEl: HTMLElement, table: HTMLElement, th: HTMLElement) {
    e.preventDefault();
    e.stopPropagation();
    const doc = th.ownerDocument;
    const startX = e.clientX;
    const start = this.widthOf(col);
    const startTable = parseFloat(table.style.width) || table.offsetWidth;
    let width = start;
    th.draggable = false;
    doc.body.addClass("odd-table-resizing");
    const move = (ev: MouseEvent) => {
      width = Math.max(MIN_WIDTH, Math.round(start + ev.clientX - startX));
      colEl.style.width = `${width}px`;
      table.style.width = `${startTable + width - start}px`;
    };
    const up = () => {
      doc.removeEventListener("mousemove", move);
      doc.removeEventListener("mouseup", up);
      doc.body.removeClass("odd-table-resizing");
      th.draggable = true;
      this.resizedAt = Date.now();
      if (width !== start) this.change(() => (this.table.view.widths[col.id] = width));
    };
    doc.addEventListener("mousemove", move);
    doc.addEventListener("mouseup", up);
  }

  private startRowResize(e: MouseEvent, rowId: string, tr: HTMLElement, handle: HTMLElement) {
    e.preventDefault();
    e.stopPropagation();
    const doc = tr.ownerDocument;
    const startY = e.clientY;
    const start = tr.getBoundingClientRect().height;
    let height = start;
    handle.draggable = false;
    doc.body.addClass("odd-table-resizing-row");
    const move = (ev: MouseEvent) => {
      height = Math.max(ROW_HEIGHT, Math.round(start + ev.clientY - startY));
      tr.style.height = `${height}px`;
    };
    const up = () => {
      doc.removeEventListener("mousemove", move);
      doc.removeEventListener("mouseup", up);
      doc.body.removeClass("odd-table-resizing-row");
      handle.draggable = true;
      if (Math.abs(height - start) < 2) return;
      this.change(() => {
        const r = findRow(this.table, rowId);
        if (!r) return;
        if (height <= ROW_HEIGHT) delete r.height;
        else r.height = height;
      });
    };
    doc.addEventListener("mousemove", move);
    doc.addEventListener("mouseup", up);
  }

  private clearDropMarks() {
    this.contentEl
      .querySelectorAll(".is-drop-before, .is-drop-after, .is-drop-into")
      .forEach((el) => el.removeClass("is-drop-before", "is-drop-after", "is-drop-into"));
  }

  private renderRow(body: HTMLElement, row: Row, g: RowGroup) {
    const tr = body.createEl("tr", { cls: "odd-table-row" });
    // Made taller by hand: a minimum, text with several lines can still make it taller.
    if (row.height) tr.style.height = `${row.height}px`;
    this.rowEls.set(row.id, tr);
    this.order.push(row.id);
    // Row number like a spreadsheet; on hover it turns into the drag handle (click: row menu).
    const handle = tr.createEl("td", {
      cls: "odd-table-handle",
      attr: { "aria-label": "Drag to move\nClick for options" }
    });
    handle.createSpan({ cls: "odd-table-rownum", text: String(this.order.length) });
    setIcon(handle.createSpan({ cls: "odd-table-grip" }), "grip-vertical");
    handle.addEventListener("click", () => rowMenu(this.host, row.id, g, handle));
    const sizer = handle.createDiv({
      cls: "odd-table-row-resizer",
      attr: { "aria-label": "Drag to make the row taller\nDouble-click: back to normal" }
    });
    sizer.addEventListener("mousedown", (e) => this.startRowResize(e, row.id, tr, handle));
    sizer.addEventListener("click", (e) => e.stopPropagation());
    sizer.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      this.change(() => {
        const r = findRow(this.table, row.id);
        if (r) delete r.height;
      });
    });
    tr.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement).closest("input, textarea, a")) return;
      e.preventDefault();
      const cell = (e.target as HTMLElement).closest<HTMLElement>("td.odd-table-cell");
      // Inside a selection of several cells: act on all of them.
      const range = this.selectedRange();
      if (cell?.hasClass("is-selected") && range) {
        this.finishEditing(true);
        selectionMenu(this.host, range, e);
        return;
      }
      rowMenu(this.host, row.id, g, null, e, cell?.dataset.col);
    });

    for (const col of this.shownColumns()) {
      const td = tr.createEl("td", { cls: `odd-table-cell is-${col.type}` });
      td.dataset.col = col.id;
      this.cellEls.set(cellKey(row.id, col.id), td);
      this.renderCell(td, row, col);
      td.addEventListener("click", (e) => this.onCellClick(e, td, row.id, col.id));
      // Shift+click selects: don't let the browser select the text in between.
      td.addEventListener("mousedown", (e) => e.shiftKey && e.preventDefault());
    }
    tr.createEl("td", { cls: "odd-table-filler" });

    handle.draggable = true;
    handle.addEventListener("dragstart", (e) => {
      // Sorted: rows can still go to another group, just not be put in your own order.
      if (this.table.view.sort.length && !this.table.view.group) {
        e.preventDefault();
        new Notice("The rows are sorted. Remove the sort to put them in your own order.");
        return;
      }
      this.drag = { kind: "row", id: row.id, group: g.key };
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", row.id);
        e.dataTransfer.setDragImage(tr, 16, 16);
      }
      tr.addClass("is-dragging");
    });
    handle.addEventListener("dragend", () => {
      this.drag = null;
      tr.removeClass("is-dragging");
      this.clearDropMarks();
    });
    tr.addEventListener("dragover", (e) => {
      const d = this.drag;
      if (d?.kind !== "row" || d.id === row.id || (d.group === g.key && this.table.view.sort.length)) return;
      e.preventDefault();
      const r = tr.getBoundingClientRect();
      this.clearDropMarks();
      tr.addClass(e.clientY > r.top + r.height / 2 ? "is-drop-after" : "is-drop-before");
    });
    tr.addEventListener("drop", (e) => {
      const d = this.drag;
      if (d?.kind !== "row") return;
      e.preventDefault();
      const after = tr.hasClass("is-drop-after");
      this.drag = null;
      this.change(() => {
        const moved = findRow(this.table, d.id);
        if (moved) moveToGroup(this.table, moved, d.group, g);
        if (!this.table.view.sort.length) moveRow(this.table, d.id, row.id, after);
      });
    });
  }

  /** A group's title row takes rows dragged from another group (handy when it's empty or folded). */
  private dropIntoGroup(tr: HTMLElement, g: RowGroup) {
    tr.addEventListener("dragover", (e) => {
      const d = this.drag;
      if (d?.kind !== "row" || d.group === g.key) return;
      e.preventDefault();
      this.clearDropMarks();
      tr.addClass("is-drop-into");
    });
    tr.addEventListener("drop", (e) => {
      const d = this.drag;
      if (d?.kind !== "row" || d.group === g.key) return;
      e.preventDefault();
      this.drag = null;
      this.change(() => {
        const moved = findRow(this.table, d.id);
        if (moved) moveToGroup(this.table, moved, d.group, g);
        // First in the group, under its title.
        const first = g.rows.find((r) => r.id !== d.id);
        if (first && !this.table.view.sort.length) moveRow(this.table, d.id, first.id, false);
      });
    });
  }

  /** `rowLines`: lines the row has room for (it's taller because of another column; see `fitRows`). */
  private renderCell(td: HTMLElement, row: Row, col: Column, rowLines = 1) {
    td.empty();
    td.removeClass("is-editing");
    td.toggleClass("is-fitted", rowLines > 1);
    const v = row.cells[col.id];
    switch (col.type) {
      case "text":
      case "longtext": {
        if (typeof v !== "string") return;
        // A row dragged taller shows as many lines as fit, in every text column.
        const fit = row.height ? Math.floor((row.height - TEXT_PADDING) / TEXT_LINE) : 1;
        const lines = Math.max(linesOf(col), fit, rowLines);
        let div = td.createDiv({ cls: "odd-table-text" });
        // Several lines: the text wraps (long text keeps its line breaks) and is cut off after `lines`.
        if (lines > 1) {
          div.addClass("is-wrapping");
          div = div.createDiv({ cls: "odd-table-lines" });
          div.style.setProperty("--odd-table-lines", String(lines));
        }
        this.renderInline(div, parseInline(col.type === "longtext" && lines === 1 ? v.replace(/\s*\n\s*/g, " ") : v));
        return;
      }
      case "checkbox": {
        const box = td.createDiv({ cls: "odd-table-check" }).createEl("input", { type: "checkbox" });
        box.checked = v === true;
        box.addEventListener("click", (e) => {
          e.stopPropagation();
          if (e.shiftKey) {
            e.preventDefault(); // selecting, not ticking
            this.select({ row: row.id, col: col.id }, true);
            return;
          }
          this.select({ row: row.id, col: col.id });
          this.setValue(row.id, col.id, box.checked);
        });
        return;
      }
      case "tags": {
        if (!Array.isArray(v)) return;
        const wrap = td.createDiv({ cls: "odd-table-tags" });
        for (const id of v) {
          const opt = col.options.find((o) => o.id === id);
          if (opt) createPill(wrap, opt);
        }
        return;
      }
      case "date":
        if (typeof v === "string") td.createDiv({ cls: "odd-table-date", text: formatDate(v) });
        return;
    }
  }

  // ---------- comments (Odd Comments, optional) ----------

  /** A 💬 badge on cells that have open comments. Called after drawing and when comments change. */
  decorateComments() {
    for (const el of Array.from(this.contentEl.querySelectorAll(".odd-table-comment"))) el.remove();
    for (const el of Array.from(this.contentEl.querySelectorAll(".has-comment"))) el.removeClass("has-comment");
    const threads = pluginMethod<CellThreads>(this.app, "tableCellThreads");
    const open = pluginMethod<OpenThread>(this.app, "openThread");
    if (!threads || !this.file || this.error) return;
    const byCell = new Map<string, string[]>();
    for (const t of threads(this.file.path)) {
      const key = cellKey(t.row, t.col);
      byCell.set(key, [...(byCell.get(key) ?? []), t.id]);
    }
    for (const [key, ids] of byCell) {
      const td = this.cellEls.get(key);
      if (!td) continue;
      td.addClass("has-comment");
      const badge = td.createDiv({
        cls: "odd-table-comment",
        attr: { "aria-label": ids.length > 1 ? `${ids.length} comments` : "1 comment" }
      });
      setIcon(badge, "message-square");
      badge.addEventListener("click", (e) => {
        e.stopPropagation();
        if (ids[0]) open?.(ids[0]);
      });
    }
  }

  /** Public, for Odd Comments: scrolls to a cell and flashes it. */
  revealCell(rowId: string, colId: string) {
    const g = arrange(this.table).groups.find((x) => x.rows.some((r) => r.id === rowId));
    if (g && this.collapsed.delete(g.key)) this.render();
    const td = this.cellEls.get(cellKey(rowId, colId));
    if (!td) {
      new Notice("This cell isn't shown: its row was deleted or is hidden by a filter.");
      return;
    }
    td.scrollIntoView({ block: "center", inline: "nearest" });
    td.removeClass("is-flashing");
    void td.offsetWidth; // restart the animation
    td.addClass("is-flashing");
    window.setTimeout(() => td.removeClass("is-flashing"), FLASH_MS);
  }

  // ---------- columns and rows ----------

  private headerOf(colId: string): HTMLElement | null {
    return this.contentEl.querySelector<HTMLElement>(`th[data-col="${CSS.escape(colId)}"]`);
  }

  /** The column panel, opened from the column's type icon. */
  private editColumn(colId: string) {
    const icon = this.contentEl.querySelector<HTMLElement>(`th[data-col="${CSS.escape(colId)}"] .odd-table-th-icon`);
    if (icon) openColumnPopover(this, icon, colId);
  }

  /** A new Text column, right away (click its icon to change it). */
  private newColumn(index: number) {
    const taken = new Set(this.table.columns.map((c) => c.name.toLowerCase()));
    let name = "Text";
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `Text ${i}`;
    this.change(() => insertColumn(this.table, makeColumn(this.table, name, "text"), index));
  }

  private insertRow(index: number, g: RowGroup) {
    let id = "";
    this.change(() => (id = addRow(this.table, index, structuredClone(g.cells)).id));
    if (!this.rowEls.has(id)) {
      new Notice("The new row is hidden by a filter.");
      return;
    }
    this.rowEls.get(id)?.scrollIntoView({ block: "nearest" });
    const first = this.table.columns.find((c) => c.type === "text");
    if (first) this.startEdit(id, first.id);
  }

  // ---------- editing cells ----------

  private finishEditing(commit: boolean) {
    const e = this.editing;
    this.editing = null;
    e?.finish(commit);
  }

  /**
   * An inline editor is closing, before it saves its value. A change from disk that came in
   * meanwhile is loaded first, so the value is then saved on top of it (rows and columns are
   * looked up by id) and neither the teammate's edit nor this one is lost.
   */
  private endEdit(key: string) {
    if (this.editing?.key === key) this.editing = null;
    const pending = this.pendingData;
    if (pending === null) return;
    this.pendingData = null;
    this.forgetHistory();
    this.parseData(pending);
    this.stale = true;
    // A file that no longer reads can't take the edit (`change` refuses): show its error now.
    if (this.error) this.render();
  }

  /** After an edit that saved nothing: the whole table if it was reloaded meanwhile, else `fallback`. */
  private settle(fallback: () => void) {
    if (this.stale) this.render();
    else fallback();
  }

  private onCellClick(e: MouseEvent, td: HTMLElement, rowId: string, colId: string) {
    if (e.shiftKey) {
      this.finishEditing(true);
      this.select({ row: rowId, col: colId }, true);
      return;
    }
    if ((e.target as HTMLElement).closest("a, input, textarea") || td.hasClass("is-editing")) return;
    // Like a spreadsheet: the first click selects the cell (⌘C / ⌘V), a second one (or a
    // double-click) edits it, with the cursor at the end.
    const s = this.selection;
    const only = (c: CellRef) => c.row === rowId && c.col === colId;
    if (s && only(s.anchor) && only(s.focus)) this.startEdit(rowId, colId);
    else this.select({ row: rowId, col: colId });
  }

  /** A letter, digit or symbol typed on a selected text or tags cell: edit it, starting with that. */
  private onTypeKey(e: KeyboardEvent) {
    const s = this.selection;
    if (!s || this.editing || e.defaultPrevented || e.isComposing || this.typing()) return;
    // Shortcuts aren't typing; ⌥ on a Mac and AltGr (Ctrl+Alt) on Windows type symbols like @.
    const shortcut = e.metaKey || (e.ctrlKey && !e.altKey) || (e.altKey && !e.ctrlKey && !Platform.isMacOS);
    if (e.key.length !== 1 || shortcut) return;
    if (this.app.workspace.getActiveViewOfType(TableView) !== this) return;
    const type = findColumn(this.table, s.anchor.col)?.type;
    if (type !== "text" && type !== "longtext" && type !== "tags") return;
    e.preventDefault();
    this.startEdit(s.anchor.row, s.anchor.col, { typed: e.key });
  }

  /** Enter on a selected cell edits it, its text all selected (typing replaces it). */
  private onEnterKey(e: KeyboardEvent) {
    const s = this.selection;
    if (e.defaultPrevented || this.typing() || this.editing || !s) return true;
    this.goTo(s.anchor);
    return false;
  }

  /** Backspace / Delete on selected cells empties them. */
  private onClearKey(e: KeyboardEvent) {
    const range = this.selectedRange();
    if (e.defaultPrevented || this.typing() || this.editing || !range) return true;
    this.change(() => clearCells(this.table, range));
    return false;
  }

  // ---------- selecting, copying, pasting ----------

  /** Selects one cell, or (`extend`, Shift+click) every cell from the last one clicked to it. */
  private select(cell: CellRef | null, extend = false) {
    if (!cell) this.selection = null;
    else if (extend && this.selection) this.selection = { anchor: this.selection.anchor, focus: cell };
    else this.selection = { anchor: cell, focus: cell };
    this.paintSelection();
  }

  private selectedRange(): CellRange | null {
    const s = this.selection;
    if (!s) return null;
    const range = rangeBetween(this.order, this.shownColumns(), s.anchor, s.focus);
    return range.rows.length && range.cols.length ? range : null;
  }

  private paintSelection() {
    for (const el of Array.from(this.contentEl.querySelectorAll(".is-selected, .is-selection-anchor, .is-current"))) {
      el.removeClass("is-selected", "is-selection-anchor", "is-current");
    }
    const range = this.selectedRange();
    if (!range || !this.selection) return;
    // The clicked cell's row is lightly tinted, to keep your place along a wide table.
    this.rowEls.get(this.selection.anchor.row)?.addClass("is-current");
    const many = range.rows.length * range.cols.length > 1;
    for (const r of range.rows) {
      for (const c of range.cols) {
        const td = this.cellEls.get(cellKey(r, c));
        if (!td) continue;
        if (many) td.addClass("is-selected");
        if (r === this.selection.anchor.row && c === this.selection.anchor.col) td.addClass("is-selection-anchor");
      }
    }
  }

  /** In a text field, ⌘C copies its text, as usual. */
  private typing(): boolean {
    const active = this.contentEl.ownerDocument.activeElement;
    return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
  }

  private onCopyKey() {
    const range = this.selectedRange();
    if (this.typing() || !range) return true;
    const text = copyText(this.table, range);
    void navigator.clipboard.writeText(text).then(
      () => {
        const n = range.rows.length * range.cols.length;
        if (n > 1) new Notice(`Copied ${n} cells.`);
      },
      () => new Notice("Couldn't copy the cells. Try again.")
    );
    return false;
  }

  private onPasteKey() {
    const s = this.selection;
    if (this.typing() || !s) return true;
    void navigator.clipboard.readText().then(
      (text) => this.paste(text),
      () => new Notice("Couldn't read what was copied. Try again.")
    );
    return false;
  }

  private onPasteInCell(e: ClipboardEvent) {
    const target = e.target as HTMLElement | null;
    const td = target?.closest<HTMLElement>("td.odd-table-cell.is-editing");
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!td || !isManyCells(text)) return;
    const rowId = [...this.rowEls].find(([, tr]) => tr.contains(td))?.[0];
    const colId = td.dataset.col;
    if (!rowId || !colId) return;
    e.preventDefault();
    this.finishEditing(false);
    this.selection = { anchor: { row: rowId, col: colId }, focus: { row: rowId, col: colId } };
    this.paste(text);
  }

  private onEscapeKey() {
    if (this.typing() || !this.selection) return true;
    this.select(null);
    return false;
  }

  /** Pastes at the selection's top-left cell (a single copied cell fills the whole selection). */
  private paste(text: string) {
    const range = this.selectedRange();
    if (!range || this.error) return;
    this.finishEditing(true);
    const order = [...this.order];
    const start = { row: range.rows[0]!, col: range.cols[0]! };
    let result: ReturnType<typeof pasteCells> | null = null;
    this.change(() => (result = pasteCells(this.table, order, start, parseTsv(text), range, this.shownColumns())));
    const res = result as ReturnType<typeof pasteCells> | null;
    if (!res?.range.rows.length) return;
    const last = { row: res.range.rows.at(-1)!, col: res.range.cols.at(-1)! };
    this.selection = { anchor: start, focus: last };
    this.paintSelection();
    const added = res.range.rows.filter((id) => !order.includes(id)).length;
    const notes: string[] = [];
    if (added) notes.push(`Added ${added} ${added === 1 ? "row" : "rows"}.`);
    if (res.droppedCols) {
      notes.push(
        `${res.droppedCols} copied ${res.droppedCols === 1 ? "column didn't" : "columns didn't"} fit and ${res.droppedCols === 1 ? "was" : "were"} left out.`
      );
    }
    if (notes.length) new Notice(notes.join(" "));
  }

  /** Opens a cell's editor (`start`: where the cursor goes, see EditStart). */
  private startEdit(rowId: string, colId: string, start: EditStart = "end") {
    this.finishEditing(true); // may redraw the table, so look the cell up afterwards
    const row = findRow(this.table, rowId);
    const col = findColumn(this.table, colId);
    const td = this.cellEls.get(cellKey(rowId, colId));
    if (!row || !col || !td) return;
    this.select({ row: rowId, col: colId }); // also when moving with Enter / Tab
    switch (col.type) {
      case "text":
        return editText(this.host, td, row, col, start);
      case "longtext":
        return editLongText(this.host, td, row, col, start);
      case "tags":
        return void new TagPicker(this.host, td, row, col, typeof start === "object" ? start.typed : "");
      case "date":
        return editDate(this.host, td, row, col);
      case "checkbox":
        return this.setValue(row.id, col.id, row.cells[col.id] !== true);
    }
  }

  /** Saves one cell; redraws only that cell unless the row may move (sorted, filtered, grouped). */
  private setValue(rowId: string, colId: string, value: CellValue | undefined) {
    const v = this.table.view;
    const moves =
      this.stale || v.group === colId || v.sort.some((s) => s.col === colId) || v.filter.some((f) => f.col === colId);
    this.change(() => {
      const row = findRow(this.table, rowId);
      const col = findColumn(this.table, colId);
      if (row && col) setCell(row, col, value);
    }, moves);
    if (!moves) this.redrawCell(rowId, colId);
  }

  private redrawCell(rowId: string, colId: string) {
    const row = findRow(this.table, rowId);
    const col = findColumn(this.table, colId);
    const td = this.cellEls.get(cellKey(rowId, colId));
    if (!row || !col || !td) return;
    this.renderCell(td, row, col);
    // The row may now be taller or shorter: the other text cells follow (redrawing drops 💬 badges).
    this.fitRows([rowId]);
    this.decorateComments();
  }

  /**
   * A row made taller by a column showing several lines: the other text cells in it that are cut
   * off use the extra lines too. Measured after drawing (only the browser knows how tall a row
   * came out). Cells go back to their own lines first, so a row can also get shorter again.
   */
  private fitRows(rowIds: Iterable<string> = [...this.rowEls.keys()]) {
    if (!this.table.columns.some((c) => linesOf(c) > 1)) return;
    const texts = this.table.columns.filter((c) => c.type === "text" || c.type === "longtext");
    for (const id of rowIds) {
      const row = findRow(this.table, id);
      const tr = this.rowEls.get(id);
      if (!row || !tr) continue;
      const cells = texts
        .map((col) => ({ col, td: this.cellEls.get(cellKey(id, col.id)) }))
        .filter((c): c is { col: Column; td: HTMLTableCellElement } => !!c.td && !c.td.hasClass("is-editing"));
      for (const { col, td } of cells) if (td.hasClass("is-fitted")) this.renderCell(td, row, col);
      const height = tr.offsetHeight; // 0 while the tab is hidden: fitted when shown (onResize)
      const fit = Math.floor((height - TEXT_PADDING) / TEXT_LINE);
      if (fit <= 1) continue;
      for (const { col, td } of cells) if (isCutOff(td)) this.renderCell(td, row, col, fit);
    }
  }

  override onResize() {
    super.onResize();
    if (this.error || !this.table.columns.some((c) => linesOf(c) > 1)) return;
    this.fitRows();
    this.decorateComments();
  }

  private goTo(target: CellRef | null) {
    if (!target) return;
    this.cellEls.get(cellKey(target.row, target.col))?.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.startEdit(target.row, target.col, "all");
  }

  /** What the menus, the Sort / Filter panels and the cell editors work with (see their `*Host` types). */
  private makeHost(): MenuHost & TagPickerHost {
    // Getters, so the menus and editors always see the current table (it's replaced on undo and reload).
    const view = this;
    return {
      get app() {
        return view.app;
      },
      get table() {
        return view.table;
      },
      get file() {
        return view.file;
      },
      change: (fn) => this.change(fn),
      editColumn: (colId) => this.editColumn(colId),
      newColumn: (index) => this.newColumn(index),
      insertRow: (index, g) => this.insertRow(index, g),
      openReplace: (col, anchor) =>
        openReplacePopover(
          {
            get app() {
              return view.app;
            },
            get table() {
              return view.table;
            },
            change: (fn) => this.change(fn),
            filteredRows: () => arrange(this.table).groups.flatMap((g) => g.rows.map((r) => r.id))
          },
          anchor.isConnected ? anchor : (this.headerOf(col.id) ?? anchor),
          col
        ),
      openFilters: () => {
        const tool = this.contentEl.querySelector<HTMLElement>('.odd-table-tool[data-kind="filter"]');
        if (tool) openFilterPopover(this.host, tool);
      },
      sourcePath: () => this.file?.path ?? "",
      editing: (e) => (this.editing = e),
      endEdit: (key) => this.endEdit(key),
      settle: (fallback) => this.settle(fallback),
      setValue: (rowId, colId, value) => this.setValue(rowId, colId, value),
      redrawCell: (rowId, colId) => this.redrawCell(rowId, colId),
      moveTo: (rowId, colId, move, close) => {
        // Worked out before closing: saving may move the row (sorted or grouped tables).
        const target = neighbour(this.order, this.shownColumns(), rowId, colId, move);
        close();
        this.goTo(target);
      }
    };
  }
}

/** Is a view type registered (by us or another plugin)? Private registry, guarded. */
function hasViewType(app: App, type: string): boolean {
  const registry = (app as unknown as { viewRegistry?: { viewByType?: Record<string, unknown> } }).viewRegistry;
  return !!registry?.viewByType?.[type];
}

/** Is a text cell's text cut off (ellipsis on one line, or more lines than shown)? */
function isCutOff(td: HTMLElement): boolean {
  const lines = td.querySelector<HTMLElement>(".odd-table-lines");
  if (lines) return lines.scrollHeight > lines.clientHeight + 1;
  const text = td.querySelector<HTMLElement>(".odd-table-text");
  return !!text && text.scrollWidth > text.clientWidth + 1;
}
