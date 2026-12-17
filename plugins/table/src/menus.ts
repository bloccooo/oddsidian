// The column menu (header click), the row menu (row number click or right-click), the menu of
// a selection of several cells (right-click in it) and the Group menu of the toolbar.
import { type App, Menu, Notice, Platform, type TFile } from "obsidian";
import {
  type Column,
  type Table,
  deleteColumn,
  deleteRow,
  duplicateRow,
  findColumn,
  findRow,
  isEmptyValue,
  plainText
} from "@oddsidian/shared/table";
import { pluginMethod } from "@oddsidian/shared/obsidian";
import { type CellRange, clearCells } from "./clipboard";
import { type RowGroup, arrange, defaultOp, moveToGroup } from "./query";
import { TYPE_ICONS, confirmDialog, formatDate } from "./ui";

/** Longest text quoted above a comment on a cell. */
const QUOTE_CHARS = 120;

/** Odd Comments' public method (optional plugin). */
type CommentOnCell = (file: TFile, row: string, col: string, quote: string) => Promise<void>;

const undoKey = () => (Platform.isMacOS ? "⌘Z" : "Ctrl+Z");

export interface MenuHost {
  readonly app: App;
  readonly table: Table;
  readonly file: TFile | null;
  /** One undoable edit, saved and redrawn. */
  change(fn: () => void): void;
  editColumn(colId: string): void;
  newColumn(index: number): void;
  insertRow(index: number, g: RowGroup): void;
  /** Opens the toolbar's Filter panel. */
  openFilters(): void;
  /** Find and replace in a text column, in a panel under `anchor`. */
  openReplace(col: Column, anchor: HTMLElement): void;
}

const bottomLeft = (el: HTMLElement, gap = 0) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.bottom + gap };
};
const below = (menu: Menu, el: HTMLElement, gap = 0) => menu.showAtPosition(bottomLeft(el, gap));

export function columnMenu(host: MenuHost, col: Column, th: HTMLElement) {
  const menu = new Menu();
  const index = () => host.table.columns.findIndex((c) => c.id === col.id);
  const item = (title: string, icon: string, onClick: () => void) =>
    menu.addItem((i) => i.setTitle(title).setIcon(icon).onClick(onClick));
  const view = () => host.table.view;

  item("Edit column…", "pencil", () => host.editColumn(col.id));
  if (col.type === "text" || col.type === "longtext") {
    item("Find and replace…", "replace", () => host.openReplace(col, th));
  }
  menu.addSeparator();
  item("Sort ascending", "arrow-up", () => host.change(() => (view().sort = [{ col: col.id, desc: false }])));
  item("Sort descending", "arrow-down", () => host.change(() => (view().sort = [{ col: col.id, desc: true }])));
  item("Filter by this column", "filter", () => {
    host.change(() => view().filter.push({ col: col.id, op: defaultOp(col.type), value: "" }));
    host.openFilters();
  });
  const grouped = view().group === col.id;
  item(grouped ? "Stop grouping" : "Group by this column", "layers", () =>
    host.change(() => (view().group = grouped ? null : col.id))
  );
  menu.addSeparator();
  item("Insert left", "arrow-left", () => host.newColumn(index()));
  item("Insert right", "arrow-right", () => host.newColumn(index() + 1));
  menu.addSeparator();
  menu.addItem((i) =>
    i
      .setTitle("Delete column")
      .setIcon("trash-2")
      .setWarning(true)
      .onClick(() => deleteColumnAsking(host, col))
  );
  below(menu, th);
}

/** Deletes a column; asks first if some rows have something in it. */
function deleteColumnAsking(host: MenuHost, col: Column) {
  const name = col.name || "Untitled";
  const doIt = () => {
    host.change(() => deleteColumn(host.table, col.id));
    new Notice(`Column “${name}” deleted. ${undoKey()} to undo.`);
  };
  const used = host.table.rows.filter((r) => !isEmptyValue(r.cells[col.id])).length;
  if (!used) return doIt();
  confirmDialog(host.app, {
    title: "Delete column?",
    text: `“${name}” has something in ${used} ${used === 1 ? "row" : "rows"}. It will be deleted with the column.`,
    confirm: "Delete",
    onConfirm: doIt
  });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The menu on a right-click inside a selection of several cells. */
export function selectionMenu(host: MenuHost, range: CellRange, e: MouseEvent) {
  const menu = new Menu();
  const rows = range.rows.length;
  const cols = range.cols.length;
  menu.addItem((i) =>
    i
      .setTitle("Clear cells")
      .setIcon("eraser")
      .onClick(() => host.change(() => clearCells(host.table, range)))
  );
  menu.addSeparator();
  menu.addItem((i) =>
    i
      .setTitle(rows === 1 ? "Delete row" : `Delete ${rows} rows`)
      .setIcon("trash-2")
      .setWarning(true)
      .onClick(() => {
        host.change(() => range.rows.forEach((id) => deleteRow(host.table, id)));
        new Notice(`${plural(rows, "row", "rows")} deleted. ${undoKey()} to undo.`);
      })
  );
  menu.addItem((i) =>
    i
      .setTitle(cols === 1 ? "Delete column" : `Delete ${cols} columns`)
      .setIcon("trash-2")
      .setWarning(true)
      .onClick(() => deleteColumnsAsking(host, range.cols))
  );
  menu.showAtMouseEvent(e);
}

/** Deletes several columns at once; asks first if some rows have something in them. */
function deleteColumnsAsking(host: MenuHost, colIds: string[]) {
  if (colIds.length === 1) {
    const col = findColumn(host.table, colIds[0]!);
    if (col) deleteColumnAsking(host, col);
    return;
  }
  const doIt = () => {
    host.change(() => colIds.forEach((id) => deleteColumn(host.table, id)));
    new Notice(`${plural(colIds.length, "column", "columns")} deleted. ${undoKey()} to undo.`);
  };
  const used = host.table.rows.filter((r) => colIds.some((id) => !isEmptyValue(r.cells[id]))).length;
  if (!used) return doIt();
  confirmDialog(host.app, {
    title: `Delete ${colIds.length} columns?`,
    text: `They have something in ${plural(used, "row", "rows")}. It will be deleted with the columns.`,
    confirm: "Delete",
    onConfirm: doIt
  });
}

/** The row menu: at the mouse (right-click, with `colId` the cell clicked) or under `anchor`. */
export function rowMenu(
  host: MenuHost,
  rowId: string,
  g: RowGroup,
  anchor: HTMLElement | null,
  e?: MouseEvent,
  colId?: string
) {
  const menu = new Menu();
  const index = () => host.table.rows.findIndex((r) => r.id === rowId);
  const comment = pluginMethod<CommentOnCell>(host.app, "commentOnTableCell");
  const file = host.file;
  if (comment && colId && file) {
    menu.addItem((i) =>
      i
        .setTitle("Comment on this cell")
        .setIcon("message-square")
        .onClick(() => void comment(file, rowId, colId, cellQuote(host.table, rowId, colId)))
    );
    menu.addSeparator();
  }
  const item = (title: string, icon: string, onClick: () => void) =>
    menu.addItem((i) => i.setTitle(title).setIcon(icon).onClick(onClick));
  item("Insert above", "arrow-up", () => host.insertRow(index(), g));
  item("Insert below", "arrow-down", () => host.insertRow(index() + 1, g));
  item("Duplicate", "copy", () => host.change(() => duplicateRow(host.table, rowId)));
  const others = arrange(host.table).groups.filter((x) => x.key !== g.key);
  if (host.table.view.group && others.length) {
    const at = e ? { x: e.clientX, y: e.clientY } : anchor ? bottomLeft(anchor) : null;
    item("Move to group…", "folder-input", () => at && moveToGroupMenu(host, rowId, g, others, at));
  }
  menu.addSeparator();
  menu.addItem((i) =>
    i
      .setTitle("Delete row")
      .setIcon("trash-2")
      .setWarning(true)
      .onClick(() => host.change(() => deleteRow(host.table, rowId)))
  );
  if (e) menu.showAtMouseEvent(e);
  else if (anchor) below(menu, anchor);
}

/** The groups a row can go to (after "Move to group…"), where the row menu was. */
function moveToGroupMenu(host: MenuHost, rowId: string, from: RowGroup, to: RowGroup[], at: { x: number; y: number }) {
  const menu = new Menu();
  const col = findColumn(host.table, host.table.view.group);
  for (const g of to) {
    menu.addItem((i) =>
      i.setTitle(groupLabel(col, g)).onClick(() =>
        host.change(() => {
          const row = findRow(host.table, rowId);
          if (row) moveToGroup(host.table, row, from.key, g);
        })
      )
    );
  }
  menu.showAtPosition(at);
}

/** A group's title: its value (dates written out), or "No …". */
export function groupLabel(col: Column | undefined, g: RowGroup): string {
  return col?.type === "date" && g.key ? formatDate(g.key) : g.label;
}

export function groupMenu(host: MenuHost, anchor: HTMLElement) {
  const menu = new Menu();
  const v = host.table.view;
  menu.addItem((i) =>
    i
      .setTitle("No grouping")
      .setChecked(!v.group)
      .onClick(() => host.change(() => (host.table.view.group = null)))
  );
  menu.addSeparator();
  for (const col of host.table.columns) {
    menu.addItem((i) =>
      i
        .setTitle(col.name || "Untitled")
        .setIcon(TYPE_ICONS[col.type])
        .setChecked(v.group === col.id)
        .onClick(() => host.change(() => (host.table.view.group = col.id)))
    );
  }
  below(menu, anchor, 4);
}

/** Text shown above a comment about a cell: "Row · Column: value" (the row's first text column names it). */
export function cellQuote(table: Table, rowId: string, colId: string): string {
  const row = findRow(table, rowId);
  const col = findColumn(table, colId);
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
  const first = table.columns.find((c) => c.type === "text" && c.id !== col.id);
  const rowName = first && typeof row.cells[first.id] === "string" ? plainText(row.cells[first.id] as string) : "";
  const text = [rowName, `${col.name}: ${value || "(empty)"}`].filter(Boolean).join(" · ");
  return text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS - 1)}…` : text;
}
