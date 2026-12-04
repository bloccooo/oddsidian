import { CODE_VIEW_TYPE } from "@oddsidian/shared";
import {
  type App,
  DropdownComponent,
  ExtraButtonComponent,
  type HoverParent,
  type HoverPopover,
  Keymap,
  Menu,
  Notice,
  Platform,
  Scope,
  TextComponent,
  TextFileView,
  type TFile,
  type WorkspaceLeaf,
  debounce,
  parseLinktext,
  setIcon
} from "obsidian";
import { pluginMethod } from "@oddsidian/shared/obsidian";
import { openColumnPopover } from "./column-popover";
import { type Inline, parseInline, plainText } from "@oddsidian/shared/table";
import {
  type CellValue,
  type Column,
  type ColumnType,
  OPS_BY_TYPE,
  type Row,
  type Table,
  TableFormatError,
  type TagOption,
  addRow,
  deleteColumn,
  deleteRow,
  duplicateRow,
  emptyTable,
  findColumn,
  findRow,
  insertColumn,
  makeColumn,
  moveColumn,
  moveRow,
  newOptionId,
  newTable,
  nextTagColor,
  parseTable,
  serializeTable,
  setCell
} from "@oddsidian/shared/table";
import { Popover, closePopover, justClosed } from "./popover";
import { type Arranged, OP_LABELS, type RowGroup, VALUELESS_OPS, arrange, defaultOp } from "./query";
import { LinkSuggest } from "./suggest";
import { TYPE_ICONS, TYPE_LABELS, createPill } from "./ui";

export const TABLE_VIEW_TYPE = "odd-table";
export const TABLE_EXTENSION = "table";

const DEFAULT_WIDTHS: Record<ColumnType, number> = { text: 220, longtext: 260, checkbox: 100, tags: 200, date: 140 };
const MIN_WIDTH = 60;
const HANDLE_WIDTH = 40;
const ADD_WIDTH = 44;
/** Columns Tab moves between while typing (a checkbox has nothing to type). */
const TABBABLE: ColumnType[] = ["text", "longtext", "date", "tags"];

type Move = "up" | "down" | "left" | "right";
interface CellRef {
  row: string;
  col: string;
}

/** Odd Comments' public methods (optional plugin). */
type CellThreads = (path: string) => { id: string; row: string; col: string }[];
type CommentOnCell = (file: TFile, row: string, col: string, quote: string) => Promise<void>;
type OpenThread = (id: string) => void;

const cellKey = (rowId: string, colId: string) => `${rowId}:${colId}`;
const undoKey = () => (Platform.isMacOS ? "⌘Z" : "Ctrl+Z");

interface Editing {
  key: string;
  finish: (commit: boolean) => void;
}

type Drag = { kind: "row"; id: string; group: string } | { kind: "col"; id: string };

const dateFormat = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

/** "2026-11-29" → "Nov 29, 2026" (in the system's language). */
export function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? dateFormat.format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : iso;
}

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
  /** `table` was reloaded from disk but not redrawn yet (only the edited cell would have been). */
  private stale = false;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
    this.scope.register(["Mod"], "z", (e) => this.onUndoKey(e, false));
    this.scope.register(["Mod", "Shift"], "z", (e) => this.onUndoKey(e, true));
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
      this.collapsed.clear();
      this.scroller = null;
      this.pendingData = null;
    } else if (!this.error && data === serializeTable(this.table)) {
      return;
    } else if (this.editing) {
      // Redrawing now would throw away what's being typed: wait for the edit to end.
      this.pendingData = data;
      return;
    }
    this.parseData(data);
    this.render();
  }

  private parseData(data: string) {
    this.raw = data;
    try {
      this.table = data.trim() ? parseTable(data) : newTable();
      this.error = null;
    } catch (e) {
      this.error = e instanceof TableFormatError ? e.message : `Couldn't read this table: ${String(e)}`;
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

  /** Every edit goes through here: one undo step, saved, redrawn. */
  private change(fn: () => void, render = true) {
    if (this.error) return;
    const before = serializeTable(this.table);
    fn();
    if (serializeTable(this.table) !== before) {
      this.undoStack.push(before);
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.redoStack = [];
      this.requestSave();
    }
    if (render) this.render();
  }

  /** For the column panel: one undoable edit, saved and redrawn. */
  edit(fn: () => void) {
    this.change(fn);
  }

  /** For the plugin's rename handler: fix links in the open table (an undoable edit). */
  applyEdit(fn: (t: Table) => void) {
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
    if (prev === undefined) return;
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
          if (/^[a-z][a-z0-9+.-]*:/i.test(n.href)) {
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
    const path = parseLinktext(target).path;
    const a = parent.createEl("a", { cls: "internal-link", text: label, href: target });
    a.dataset.href = target;
    if (path && !this.app.metadataCache.getFirstLinkpathDest(path, source)) a.addClass("is-unresolved");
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
      return;
    }
    const arranged = arrange(this.table);
    this.renderToolbar(el.createDiv({ cls: "odd-table-toolbar" }), arranged);
    this.scroller = el.createDiv({ cls: "odd-table-scroller" });
    this.renderTable(this.scroller, arranged);
    this.decorateComments();
    this.scroller.scrollTop = top;
    this.scroller.scrollLeft = left;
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
    tool("sort", "arrow-up-down", sortLabel, v.sort.length > 0, (b) => this.openSortPopover(b));
    const filterLabel = !v.filter.length
      ? "Filter"
      : `${v.filter.length} ${v.filter.length === 1 ? "filter" : "filters"}`;
    tool("filter", "filter", filterLabel, v.filter.length > 0, (b) => this.openFilterPopover(b));
    tool("group", "layers", v.group ? `Grouped by ${name(v.group)}` : "Group", !!v.group, (b) => this.groupMenu(b));
  }

  private renderTable(parent: HTMLElement, a: Arranged) {
    const cols = this.table.columns;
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
    addBtn.onclick = () => this.newColumn(cols.length);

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
          const label = a.grouped.type === "date" && g.key ? formatDate(g.key) : g.label;
          inner.createSpan({ cls: "odd-table-group-label", text: label });
        }
        inner.createSpan({ cls: "odd-table-group-count", text: String(g.rows.length) });
        inner.onclick = () => {
          if (collapsed) this.collapsed.delete(g.key);
          else this.collapsed.add(g.key);
          this.render();
        };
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

  private renderHeader(tr: HTMLElement, col: Column, colEl: HTMLElement, table: HTMLElement) {
    const th = tr.createEl("th", { cls: "odd-table-th" });
    th.dataset.col = col.id;
    const inner = th.createDiv({ cls: "odd-table-th-inner" });
    const icon = inner.createSpan({
      cls: "odd-table-th-icon",
      attr: { "aria-label": `${TYPE_LABELS[col.type]}: click to change the column` }
    });
    setIcon(icon, TYPE_ICONS[col.type]);
    icon.addEventListener("click", (e) => {
      e.stopPropagation();
      openColumnPopover(this, icon, col.id);
    });
    inner.createSpan({ cls: "odd-table-th-name", text: col.name || "Untitled" });
    const sort = this.table.view.sort.find((s) => s.col === col.id);
    if (sort) setIcon(inner.createSpan({ cls: "odd-table-th-sort" }), sort.desc ? "arrow-down" : "arrow-up");
    const more = inner.createSpan({ cls: "odd-table-th-more", attr: { "aria-label": "Column options" } });
    setIcon(more, "more-horizontal");

    th.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).closest(".odd-table-resizer") || Date.now() - this.resizedAt < 300) return;
      this.columnMenu(col, th);
    });
    th.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.columnMenu(col, th);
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

  private clearDropMarks() {
    this.contentEl
      .querySelectorAll(".is-drop-before, .is-drop-after")
      .forEach((el) => el.removeClass("is-drop-before", "is-drop-after"));
  }

  private renderRow(body: HTMLElement, row: Row, g: RowGroup) {
    const tr = body.createEl("tr", { cls: "odd-table-row" });
    this.rowEls.set(row.id, tr);
    this.order.push(row.id);
    // Row number like a spreadsheet; on hover it turns into the drag handle (click: row menu).
    const handle = tr.createEl("td", {
      cls: "odd-table-handle",
      attr: { "aria-label": "Drag to move\nClick for options" }
    });
    handle.createSpan({ cls: "odd-table-rownum", text: String(this.order.length) });
    setIcon(handle.createSpan({ cls: "odd-table-grip" }), "grip-vertical");
    handle.addEventListener("click", () => this.rowMenu(row.id, g, handle));
    tr.addEventListener("contextmenu", (e) => {
      if ((e.target as HTMLElement).closest("input, textarea, a")) return;
      e.preventDefault();
      const cell = (e.target as HTMLElement).closest<HTMLElement>("td.odd-table-cell");
      this.rowMenu(row.id, g, null, e, cell?.dataset.col);
    });

    for (const col of this.table.columns) {
      const td = tr.createEl("td", { cls: `odd-table-cell is-${col.type}` });
      td.dataset.col = col.id;
      this.cellEls.set(cellKey(row.id, col.id), td);
      this.renderCell(td, row, col);
      td.addEventListener("click", (e) => this.onCellClick(e, td, row.id, col.id));
    }
    tr.createEl("td", { cls: "odd-table-filler" });

    handle.draggable = true;
    handle.addEventListener("dragstart", (e) => {
      if (this.table.view.sort.length) {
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
      if (d?.kind !== "row" || d.group !== g.key || d.id === row.id) return;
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
      this.change(() => moveRow(this.table, d.id, row.id, after));
    });
  }

  private renderCell(td: HTMLElement, row: Row, col: Column) {
    td.empty();
    td.removeClass("is-editing");
    const v = row.cells[col.id];
    switch (col.type) {
      case "text":
      case "longtext": {
        if (typeof v !== "string") return;
        const div = td.createDiv({ cls: "odd-table-text" });
        this.renderInline(div, parseInline(col.type === "longtext" ? v.replace(/\s*\n\s*/g, " ") : v));
        return;
      }
      case "checkbox": {
        const box = td.createEl("input", { type: "checkbox" });
        box.checked = v === true;
        box.addEventListener("click", (e) => {
          e.stopPropagation();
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
    window.setTimeout(() => td.removeClass("is-flashing"), 1600);
  }

  /** Text shown above a comment about a cell: "Column · value" (or the row's first text). */
  private cellQuote(rowId: string, colId: string): string {
    const row = findRow(this.table, rowId);
    const col = findColumn(this.table, colId);
    if (!row || !col) return "";
    const v = row.cells[col.id];
    let value = "";
    if (col.type === "checkbox") value = v === true ? "✓" : "☐";
    else if (col.type === "date" && typeof v === "string") value = formatDate(v);
    else if (col.type === "tags" && Array.isArray(v)) {
      value = v
        .map((id) => col.options.find((o) => o.id === id)?.name ?? "")
        .filter(Boolean)
        .join(", ");
    } else if (typeof v === "string") value = plainText(v);
    const first = this.table.columns.find((c) => c.type === "text" && c.id !== col.id);
    const rowName = first && typeof row.cells[first.id] === "string" ? plainText(row.cells[first.id] as string) : "";
    const text = [rowName, `${col.name}: ${value || "(empty)"}`].filter(Boolean).join(" · ");
    return text.length > 120 ? `${text.slice(0, 119)}…` : text;
  }

  // ---------- menus ----------

  private columnMenu(col: Column, th: HTMLElement) {
    const menu = new Menu();
    const index = () => this.table.columns.findIndex((c) => c.id === col.id);
    menu.addItem((i) =>
      i
        .setTitle("Edit column…")
        .setIcon("pencil")
        .onClick(() => this.editColumn(col.id))
    );
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle("Sort ascending")
        .setIcon("arrow-up")
        .onClick(() => this.change(() => (this.table.view.sort = [{ col: col.id, desc: false }])))
    );
    menu.addItem((i) =>
      i
        .setTitle("Sort descending")
        .setIcon("arrow-down")
        .onClick(() => this.change(() => (this.table.view.sort = [{ col: col.id, desc: true }])))
    );
    menu.addItem((i) =>
      i
        .setTitle("Filter by this column")
        .setIcon("filter")
        .onClick(() => {
          this.change(() => this.table.view.filter.push({ col: col.id, op: defaultOp(col.type), value: "" }));
          const tool = this.contentEl.querySelector<HTMLElement>('.odd-table-tool[data-kind="filter"]');
          if (tool) this.openFilterPopover(tool);
        })
    );
    const grouped = this.table.view.group === col.id;
    menu.addItem((i) =>
      i
        .setTitle(grouped ? "Stop grouping" : "Group by this column")
        .setIcon("layers")
        .onClick(() => this.change(() => (this.table.view.group = grouped ? null : col.id)))
    );
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle("Insert left")
        .setIcon("arrow-left")
        .onClick(() => this.newColumn(index()))
    );
    menu.addItem((i) =>
      i
        .setTitle("Insert right")
        .setIcon("arrow-right")
        .onClick(() => this.newColumn(index() + 1))
    );
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle("Delete column")
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => {
          this.change(() => deleteColumn(this.table, col.id));
          new Notice(`Column “${col.name || "Untitled"}” deleted. ${undoKey()} to undo.`);
        })
    );
    const r = th.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom });
  }

  private rowMenu(rowId: string, g: RowGroup, anchor: HTMLElement | null, e?: MouseEvent, colId?: string) {
    const menu = new Menu();
    const index = () => this.table.rows.findIndex((r) => r.id === rowId);
    const comment = pluginMethod<CommentOnCell>(this.app, "commentOnTableCell");
    if (comment && colId && this.file) {
      const file = this.file;
      menu.addItem((i) =>
        i
          .setTitle("Comment on this cell")
          .setIcon("message-square")
          .onClick(() => void comment(file, rowId, colId, this.cellQuote(rowId, colId)))
      );
      menu.addSeparator();
    }
    menu.addItem((i) =>
      i
        .setTitle("Insert above")
        .setIcon("arrow-up")
        .onClick(() => this.insertRow(index(), g))
    );
    menu.addItem((i) =>
      i
        .setTitle("Insert below")
        .setIcon("arrow-down")
        .onClick(() => this.insertRow(index() + 1, g))
    );
    menu.addItem((i) =>
      i
        .setTitle("Duplicate")
        .setIcon("copy")
        .onClick(() => this.change(() => duplicateRow(this.table, rowId)))
    );
    menu.addSeparator();
    menu.addItem((i) =>
      i
        .setTitle("Delete row")
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => this.change(() => deleteRow(this.table, rowId)))
    );
    if (e) menu.showAtMouseEvent(e);
    else if (anchor) {
      const r = anchor.getBoundingClientRect();
      menu.showAtPosition({ x: r.left, y: r.bottom });
    }
  }

  private groupMenu(anchor: HTMLElement) {
    const menu = new Menu();
    const v = this.table.view;
    menu.addItem((i) =>
      i
        .setTitle("No grouping")
        .setChecked(!v.group)
        .onClick(() => this.change(() => (this.table.view.group = null)))
    );
    menu.addSeparator();
    for (const col of this.table.columns) {
      menu.addItem((i) =>
        i
          .setTitle(col.name || "Untitled")
          .setIcon(TYPE_ICONS[col.type])
          .setChecked(v.group === col.id)
          .onClick(() => this.change(() => (this.table.view.group = col.id)))
      );
    }
    const r = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom + 4 });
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

  // ---------- sort & filter panels ----------

  private columnDropdown(parent: HTMLElement, value: string, onChange: (id: string) => void) {
    const d = new DropdownComponent(parent);
    for (const c of this.table.columns) d.addOption(c.id, c.name || "Untitled");
    d.setValue(value).onChange(onChange);
    return d;
  }

  private removeButton(parent: HTMLElement, onClick: () => void) {
    new ExtraButtonComponent(parent).setIcon("x").setTooltip("Remove").onClick(onClick);
  }

  private addLine(parent: HTMLElement, text: string, onClick: () => void) {
    const add = parent.createDiv({ cls: "odd-table-rules-add" });
    setIcon(add.createSpan({ cls: "odd-table-rules-add-icon" }), "plus");
    add.createSpan({ text });
    add.onclick = onClick;
  }

  private openSortPopover(anchor: HTMLElement) {
    const pop = new Popover({ anchor, cls: "odd-table-rules", kind: "sort", minWidth: 340 });
    const draw = () => {
      pop.el.empty();
      const rules = this.table.view.sort;
      if (!rules.length)
        pop.el.createDiv({ cls: "odd-table-rules-empty", text: "Rows are in the order you gave them." });
      rules.forEach((rule, i) => {
        const line = pop.el.createDiv({ cls: "odd-table-rule" });
        this.columnDropdown(line, rule.col, (id) => {
          this.change(() => (this.table.view.sort[i]!.col = id));
          draw();
        });
        new DropdownComponent(line)
          .addOption("asc", "Ascending")
          .addOption("desc", "Descending")
          .setValue(rule.desc ? "desc" : "asc")
          .onChange((d) => this.change(() => (this.table.view.sort[i]!.desc = d === "desc")));
        this.removeButton(line, () => {
          this.change(() => this.table.view.sort.splice(i, 1));
          draw();
        });
      });
      const unused = this.table.columns.find((c) => !rules.some((r) => r.col === c.id));
      if (unused) {
        this.addLine(pop.el, "Add a sort", () => {
          this.change(() => this.table.view.sort.push({ col: unused.id, desc: false }));
          draw();
        });
      }
    };
    draw();
  }

  private openFilterPopover(anchor: HTMLElement) {
    const pop = new Popover({ anchor, cls: "odd-table-rules", kind: "filter", minWidth: 420 });
    const draw = () => {
      pop.el.empty();
      const rules = this.table.view.filter;
      if (!rules.length) pop.el.createDiv({ cls: "odd-table-rules-empty", text: "Every row is shown." });
      if (rules.length > 1) pop.el.createDiv({ cls: "odd-table-rules-empty", text: "Rows must match all of these." });
      rules.forEach((rule, i) => {
        const col = findColumn(this.table, rule.col);
        if (!col) return;
        const line = pop.el.createDiv({ cls: "odd-table-rule" });
        this.columnDropdown(line, rule.col, (id) => {
          const next = findColumn(this.table, id);
          if (!next) return;
          this.change(() => (this.table.view.filter[i] = { col: id, op: defaultOp(next.type), value: "" }));
          draw();
        });
        const ops = new DropdownComponent(line);
        for (const op of OPS_BY_TYPE[col.type]) ops.addOption(op, OP_LABELS[op]);
        ops.setValue(rule.op).onChange((op) => {
          this.change(() => (this.table.view.filter[i]!.op = op as typeof rule.op));
          draw();
        });
        if (!VALUELESS_OPS.includes(rule.op)) this.filterValue(line, col, rule.value, i);
        this.removeButton(line, () => {
          this.change(() => this.table.view.filter.splice(i, 1));
          draw();
        });
      });
      const first = this.table.columns[0];
      if (first) {
        this.addLine(pop.el, "Add a filter", () => {
          this.change(() => this.table.view.filter.push({ col: first.id, op: defaultOp(first.type), value: "" }));
          draw();
        });
      }
    };
    draw();
  }

  private filterValue(line: HTMLElement, col: Column, value: string, i: number) {
    const set = (v: string) => this.change(() => (this.table.view.filter[i]!.value = v));
    if (col.type === "tags") {
      const d = new DropdownComponent(line).addOption("", "Choose a tag…");
      for (const o of col.options) d.addOption(o.id, o.name || "Untitled");
      d.setValue(value).onChange(set);
    } else if (col.type === "date") {
      const input = line.createEl("input", { type: "date", cls: "odd-table-rule-date" });
      input.value = value;
      input.addEventListener("change", () => set(input.value));
    } else {
      const t = new TextComponent(line).setPlaceholder("Value").setValue(value);
      t.inputEl.addClass("odd-table-rule-text");
      t.onChange(debounce((v: string) => set(v), 250, true));
    }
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
    if ((e.target as HTMLElement).closest("a, input, textarea") || td.hasClass("is-editing")) return;
    this.startEdit(rowId, colId);
  }

  private startEdit(rowId: string, colId: string) {
    this.finishEditing(true); // may redraw the table, so look the cell up afterwards
    const row = findRow(this.table, rowId);
    const col = findColumn(this.table, colId);
    const td = this.cellEls.get(cellKey(rowId, colId));
    if (!row || !col || !td) return;
    switch (col.type) {
      case "text":
        return this.editText(td, row, col);
      case "longtext":
        return this.editLongText(td, row, col);
      case "tags":
        return this.editTags(td, row, col);
      case "date":
        return this.editDate(td, row, col);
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
    if (row && col && td) this.renderCell(td, row, col);
  }

  /**
   * The cell Enter (down), Shift+Enter (up), Tab (right) and Shift+Tab (left) go to, in the order
   * shown. Tab skips checkboxes and wraps to the next / previous row. Worked out before saving
   * the current cell, since saving may move its row (sorted or grouped tables).
   */
  private neighbour(rowId: string, colId: string, move: Move): CellRef | null {
    const r = this.order.indexOf(rowId);
    if (r < 0) return null;
    if (move === "up" || move === "down") {
      const next = this.order[r + (move === "down" ? 1 : -1)];
      return next ? { row: next, col: colId } : null;
    }
    const cols = this.table.columns.filter((c) => TABBABLE.includes(c.type) || c.id === colId);
    const c = cols.findIndex((x) => x.id === colId);
    const dir = move === "right" ? 1 : -1;
    const sameRow = cols[c + dir];
    if (sameRow && sameRow.id !== colId) return { row: rowId, col: sameRow.id };
    const nextRow = this.order[r + dir];
    const wrapCols = cols.filter((x) => TABBABLE.includes(x.type));
    const wrapCol = dir === 1 ? wrapCols[0] : wrapCols[wrapCols.length - 1];
    return nextRow && wrapCol ? { row: nextRow, col: wrapCol.id } : null;
  }

  private goTo(target: CellRef | null) {
    if (!target) return;
    this.cellEls.get(cellKey(target.row, target.col))?.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.startEdit(target.row, target.col);
  }

  /** Enter / Tab handling shared by the inline editors. Returns true if the key was a move. */
  private moveKey(e: KeyboardEvent, rowId: string, colId: string, finish: (commit: boolean) => void): boolean {
    let move: Move | null = null;
    if (e.key === "Enter") move = e.shiftKey ? "up" : "down";
    else if (e.key === "Tab") move = e.shiftKey ? "left" : "right";
    if (!move) return false;
    e.preventDefault();
    const target = this.neighbour(rowId, colId, move);
    finish(true);
    this.goTo(target);
    return true;
  }

  private editText(td: HTMLElement, row: Row, col: Column) {
    const key = cellKey(row.id, col.id);
    const original = typeof row.cells[col.id] === "string" ? (row.cells[col.id] as string) : "";
    td.empty();
    td.addClass("is-editing");
    const input = td.createEl("input", { type: "text", cls: "odd-table-input" });
    input.value = original;
    const suggest = new LinkSuggest(this.app, input, () => this.file?.path ?? "");
    let done = false;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      suggest.close();
      this.endEdit(key);
      const value = input.value.trim();
      if (commit && value !== original) this.setValue(row.id, col.id, value);
      else this.settle(() => this.redrawCell(row.id, col.id));
    };
    this.editing = { key, finish };
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || this.moveKey(e, row.id, col.id, finish)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  private editLongText(td: HTMLElement, row: Row, col: Column) {
    const key = cellKey(row.id, col.id);
    const original = typeof row.cells[col.id] === "string" ? (row.cells[col.id] as string) : "";
    td.addClass("is-editing");
    const holder: { ta?: HTMLTextAreaElement; suggest?: LinkSuggest } = {};
    const pop = new Popover({
      anchor: td,
      cls: "odd-table-longtext",
      kind: "cell",
      placement: "over",
      minWidth: Math.max(td.offsetWidth, 340),
      onClose: () => {
        holder.suggest?.close();
        this.endEdit(key);
        const value = (holder.ta?.value ?? original).replace(/\s+$/, "");
        if (value !== original) this.setValue(row.id, col.id, value);
        else this.settle(() => td.removeClass("is-editing"));
      }
    });
    const ta = pop.el.createEl("textarea", { cls: "odd-table-longtext-input", attr: { placeholder: "Write here…" } });
    holder.ta = ta;
    ta.value = original;
    holder.suggest = new LinkSuggest(this.app, ta, () => this.file?.path ?? "");
    const mod = Platform.isMacOS ? "⌘" : "Ctrl";
    pop.el.createDiv({ cls: "odd-table-longtext-hint", text: `${mod}+Enter or click outside to finish` });
    const grow = () => {
      ta.style.height = "auto";
      ta.style.height = `${Math.min(ta.scrollHeight + 2, 420)}px`;
    };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        pop.close();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const target = this.neighbour(row.id, col.id, e.shiftKey ? "left" : "right");
        pop.close();
        this.goTo(target);
      }
    });
    this.editing = {
      key,
      finish: (commit) => {
        if (!commit) ta.value = original;
        pop.close();
      }
    };
    grow();
    pop.place();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  private editTags(td: HTMLElement, row: Row, col: Column) {
    const key = cellKey(row.id, col.id);
    const before = Array.isArray(row.cells[col.id]) ? [...(row.cells[col.id] as string[])] : [];
    let selected = [...before];
    const created: TagOption[] = [];
    const options = () => [...col.options, ...created];
    let cancelled = false;
    td.addClass("is-editing");

    const pop = new Popover({
      anchor: td,
      cls: "odd-table-tag-picker",
      kind: "cell",
      placement: "over",
      minWidth: Math.max(td.offsetWidth, 260),
      onClose: () => {
        this.endEdit(key);
        const same = selected.length === before.length && selected.every((id, i) => before[i] === id);
        const added = created.filter((o) => selected.includes(o.id));
        if (cancelled || (same && !added.length)) {
          this.settle(() => td.removeClass("is-editing"));
          return;
        }
        if (!added.length) return this.setValue(row.id, col.id, selected);
        this.change(() => {
          const c = findColumn(this.table, col.id);
          const r = findRow(this.table, row.id);
          if (!c || !r) return;
          c.options.push(...added);
          setCell(r, c, selected);
        });
      }
    });

    const top = pop.el.createDiv({ cls: "odd-table-tag-top" });
    const pills = top.createDiv({ cls: "odd-table-tag-chosen" });
    const input = top.createEl("input", {
      type: "text",
      cls: "odd-table-tag-search",
      attr: { placeholder: col.single ? "Pick or add a tag…" : "Pick or add tags…" }
    });
    const list = pop.el.createDiv({ cls: "odd-table-tag-list" });

    type Item = { kind: "option"; opt: TagOption } | { kind: "create"; name: string };
    let items: Item[] = [];
    let active = 0;

    const drawPills = () => {
      pills.empty();
      for (const id of selected) {
        const opt = options().find((o) => o.id === id);
        if (!opt) continue;
        const pill = createPill(pills, opt);
        const x = pill.createSpan({ cls: "odd-table-pill-remove", attr: { "aria-label": "Remove" } });
        setIcon(x, "x");
        x.addEventListener("mousedown", (e) => {
          e.preventDefault();
          selected = selected.filter((s) => s !== id);
          drawPills();
          drawList();
        });
      }
    };
    const highlight = () => {
      list
        .querySelectorAll(".odd-table-tag-item.is-choice")
        .forEach((el, i) => el.toggleClass("is-selected", i === active));
    };
    const drawList = () => {
      list.empty();
      const q = input.value.trim();
      const ql = q.toLowerCase();
      items = options()
        .filter((o) => !ql || o.name.toLowerCase().includes(ql))
        .map((opt) => ({ kind: "option" as const, opt }));
      if (q && !options().some((o) => o.name.toLowerCase() === ql)) items.push({ kind: "create", name: q });
      active = Math.min(active, Math.max(0, items.length - 1));
      if (!items.length) {
        list.createDiv({
          cls: "odd-table-tag-hint",
          text: options().length ? "No tag matches." : "No tags yet: type one."
        });
      }
      items.forEach((it, i) => {
        const el = list.createDiv({ cls: "odd-table-tag-item is-choice" });
        if (it.kind === "create") {
          el.createSpan({ cls: "odd-table-tag-add", text: "Add" });
          createPill(el, { name: it.name, color: nextTagColor(options()) });
        } else {
          createPill(el, it.opt);
          if (selected.includes(it.opt.id)) setIcon(el.createSpan({ cls: "odd-table-tag-check" }), "check");
        }
        el.addEventListener("mousedown", (e) => {
          e.preventDefault();
          choose(it);
        });
        el.addEventListener("mousemove", () => {
          if (active !== i) {
            active = i;
            highlight();
          }
        });
      });
      highlight();
      const edit = list.createDiv({ cls: "odd-table-tag-item odd-table-tag-edit" });
      setIcon(edit.createSpan({ cls: "odd-table-tag-edit-icon" }), "pencil");
      edit.createSpan({ text: "Edit tags…" });
      edit.addEventListener("mousedown", (e) => {
        e.preventDefault();
        pop.close();
        this.editColumn(col.id);
      });
    };
    const choose = (it: Item) => {
      let id: string;
      if (it.kind === "create") {
        const opt: TagOption = { id: newOptionId(options()), name: it.name, color: nextTagColor(options()) };
        created.push(opt);
        id = opt.id;
      } else id = it.opt.id;
      input.value = "";
      if (col.single) {
        selected = selected[0] === id ? [] : [id];
        pop.close();
        return;
      }
      selected = selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id];
      drawPills();
      drawList();
      input.focus();
    };

    input.addEventListener("input", () => {
      active = 0;
      drawList();
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (items.length) active = (active + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
        highlight();
      } else if (e.key === "Enter") {
        e.preventDefault();
        const it = items[active];
        if (it) choose(it);
        else pop.close();
      } else if (e.key === "Backspace" && !input.value && selected.length) {
        selected = selected.slice(0, -1);
        drawPills();
        drawList();
      } else if (e.key === "Tab") {
        e.preventDefault();
        const target = this.neighbour(row.id, col.id, e.shiftKey ? "left" : "right");
        pop.close();
        this.goTo(target);
      }
    });
    this.editing = {
      key,
      finish: (commit) => {
        if (!commit) cancelled = true;
        pop.close();
      }
    };
    drawPills();
    drawList();
    pop.place();
    input.focus();
  }

  private editDate(td: HTMLElement, row: Row, col: Column) {
    const key = cellKey(row.id, col.id);
    const original = typeof row.cells[col.id] === "string" ? (row.cells[col.id] as string) : "";
    td.empty();
    td.addClass("is-editing");
    const wrap = td.createDiv({ cls: "odd-table-date-edit" });
    const input = wrap.createEl("input", { type: "date", cls: "odd-table-input" });
    input.value = original;
    const clear = wrap.createDiv({ cls: "odd-table-date-clear clickable-icon", attr: { "aria-label": "Clear" } });
    setIcon(clear, "x");
    let done = false;
    let lastKey = 0;
    const finish = (commit: boolean) => {
      if (done) return;
      done = true;
      this.endEdit(key);
      if (commit && input.value !== original) this.setValue(row.id, col.id, input.value || undefined);
      else this.settle(() => this.redrawCell(row.id, col.id));
    };
    this.editing = { key, finish };
    clear.addEventListener("mousedown", (e) => {
      e.preventDefault();
      input.value = "";
      finish(true);
    });
    input.addEventListener("keydown", (e) => {
      lastKey = Date.now();
      if (this.moveKey(e, row.id, col.id, finish)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    // A day picked in the calendar (not typed) is final.
    input.addEventListener("change", () => {
      if (input.value && Date.now() - lastKey > 300) finish(true);
    });
    input.addEventListener("blur", () => finish(true));
    input.focus();
    try {
      input.showPicker();
    } catch {
      // not allowed without a user gesture in some cases; typing still works
    }
  }
}

/** Is a view type registered (by us or another plugin)? Private registry, guarded. */
function hasViewType(app: App, type: string): boolean {
  const registry = (app as unknown as { viewRegistry?: { viewByType?: Record<string, unknown> } }).viewRegistry;
  return !!registry?.viewByType?.[type];
}
