// The small panel that opens from a column's type icon: name, type, and for tags columns the
// list of options (pills: double-click to rename, × to delete, the dot to change colour, drag
// to reorder: that order is used to sort and group).
// Every change is applied at once (one undo step each), like Obsidian's Properties.
import { type App, setIcon } from "obsidian";
import {
  COLUMN_TYPES,
  type ColumnType,
  TAG_COLORS,
  type Table,
  type TagOption,
  MAX_LINES,
  findColumn,
  linesOf,
  lossyRows,
  newOptionId,
  nextTagColor,
  updateColumn
} from "@oddsidian/shared/table";
import { Popover } from "./popover";
import { moveOption } from "./query";
import { TYPE_ICONS, TYPE_LABELS, confirmDialog } from "./ui";

/** A tags column's list, kept when the column is changed to another type. */
export interface RememberedTags {
  options: TagOption[];
  single: boolean;
}

export interface ColumnHost {
  app: App;
  table: Table;
  /** Applies an edit to the table (undoable, saved, redrawn). */
  edit(fn: () => void): void;
  /** Tag lists of columns that were tags before (by column id), to get them back. */
  rememberedTags: Map<string, RememberedTags>;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function openColumnPopover(host: ColumnHost, anchor: HTMLElement, colId: string) {
  const col = () => findColumn(host.table, colId);
  const start = col();
  if (!start) return;

  const pop = new Popover({
    anchor,
    cls: "odd-table-colpop",
    kind: "column",
    minWidth: 260,
    onClose: () => {
      saveName();
      saveLines();
    }
  });
  /** The Max lines box, if shown: saved when the panel closes too (a click outside skips its change event). */
  let saveLines = () => {};

  // ---------- name ----------
  const name = pop.el.createEl("input", {
    type: "text",
    cls: "odd-table-colpop-name",
    attr: { placeholder: "Column name", spellcheck: "false" }
  });
  name.value = start.name;
  const saveName = () => {
    const c = col();
    const v = name.value.trim();
    if (c && v && v !== c.name) host.edit(() => updateColumn(host.table, { ...c, name: v }));
  };
  name.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      pop.close();
    }
  });
  name.addEventListener("blur", saveName);

  // ---------- type ----------
  pop.el.createDiv({ cls: "odd-table-colpop-label", text: "Type" });
  const types = pop.el.createDiv({ cls: "odd-table-colpop-types" });
  const linesEl = pop.el.createDiv({ cls: "odd-table-colpop-lines" });
  const tagsEl = pop.el.createDiv({ cls: "odd-table-colpop-tags" });

  const drawTypes = () => {
    types.empty();
    const current = col()?.type;
    for (const type of COLUMN_TYPES) {
      const item = types.createDiv({ cls: "odd-table-colpop-item" });
      item.toggleClass("is-active", type === current);
      setIcon(item.createSpan({ cls: "odd-table-colpop-icon" }), TYPE_ICONS[type]);
      item.createSpan({ cls: "odd-table-colpop-text", text: TYPE_LABELS[type] });
      if (type === current) setIcon(item.createSpan({ cls: "odd-table-colpop-check" }), "check");
      item.addEventListener("click", () => setType(type));
    }
  };
  const setType = (type: ColumnType) => {
    const c = col();
    if (!c || c.type === type) return;
    saveName();
    const cur = col()!;
    // Back to tags: the list it had before, so "A, B" texts become the same tags again.
    const kept = type === "tags" ? host.rememberedTags.get(colId) : undefined;
    const draft = {
      ...cur,
      type,
      ...(kept ? { options: kept.options.map((o) => ({ ...o })), single: kept.single } : {})
    };
    const apply = () => {
      if (cur.type === "tags") {
        host.rememberedTags.set(colId, { options: cur.options.map((o) => ({ ...o })), single: cur.single });
      }
      host.edit(() => updateColumn(host.table, draft));
      drawTypes();
      drawLines();
      drawTags();
    };
    const lost = lossyRows(host.table, draft);
    if (!lost) return apply();
    confirmDialog(host.app, {
      title: `Change to ${TYPE_LABELS[type].toLowerCase()}?`,
      text:
        `${plural(lost, "row")} ${lost === 1 ? "has a value" : "have values"} in “${cur.name || "Untitled"}” that ` +
        `can't be kept as ${TYPE_LABELS[type].toLowerCase()}: ${lost === 1 ? "it" : "they"} will be changed or emptied. ` +
        "You can undo it afterwards.",
      confirm: "Change type",
      onConfirm: apply
    });
  };

  // ---------- max lines (text, long text) ----------
  const drawLines = () => {
    linesEl.empty();
    saveLines = () => {};
    const c = col();
    if (c?.type !== "text" && c?.type !== "longtext") return;
    const row = linesEl.createDiv({ cls: "odd-table-colpop-toggle" });
    row.createSpan({ text: "Max lines", attr: { "aria-label": "Rows grow to show this many lines of text" } });
    const field = row.createEl("input", {
      type: "number",
      cls: "odd-table-colpop-number",
      attr: { min: "1", max: String(MAX_LINES), step: "1" }
    });
    field.value = String(linesOf(c));
    const save = () => {
      const cur = col();
      const n = Math.round(Number(field.value));
      if (!cur || !Number.isFinite(n) || n < 1) {
        field.value = String(linesOf(cur ?? c));
        return;
      }
      const lines = Math.min(MAX_LINES, n);
      field.value = String(lines);
      if (lines !== linesOf(cur)) host.edit(() => updateColumn(host.table, { ...cur, lines }));
    };
    saveLines = save;
    field.addEventListener("change", save);
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        save();
      }
    });
  };

  // ---------- tags ----------
  const drawTags = () => {
    tagsEl.empty();
    const c = col();
    if (c?.type !== "tags") return;
    tagsEl.createDiv({ cls: "odd-table-colpop-label", text: "Tags" });
    const box = tagsEl.createDiv({ cls: "odd-table-tag-editor" });
    const pills = box.createDiv({ cls: "odd-table-tag-chosen" });
    const input = box.createEl("input", {
      type: "text",
      cls: "odd-table-tag-search",
      attr: { placeholder: c.options.length ? "Add…" : "Type tags, separated by commas", spellcheck: "false" }
    });
    const plus = box.createDiv({ cls: "odd-table-tag-plus clickable-icon", attr: { "aria-label": "Add tag" } });
    setIcon(plus, "plus");
    const palette = tagsEl.createDiv({ cls: "odd-table-palette" });
    let paletteFor: string | null = null;

    const setOptions = (fn: (opts: TagOption[]) => TagOption[]) => {
      const cur = col();
      if (!cur) return;
      host.edit(() => updateColumn(host.table, { ...cur, options: fn(cur.options.map((o) => ({ ...o }))) }));
      drawPills();
    };

    const drawPalette = () => {
      palette.empty();
      const opt = col()?.options.find((o) => o.id === paletteFor);
      palette.toggleClass("is-open", !!opt);
      if (!opt) return;
      for (const color of TAG_COLORS) {
        const dot = palette.createDiv({ cls: "odd-table-palette-dot", attr: { "aria-label": color } });
        dot.dataset.color = color;
        dot.toggleClass("is-active", opt.color === color);
        dot.addEventListener("click", () => {
          paletteFor = null;
          setOptions((opts) => opts.map((o) => (o.id === opt.id ? { ...o, color } : o)));
        });
      }
    };

    const rename = (pill: HTMLElement, opt: TagOption) => {
      pill.empty();
      pill.addClass("is-renaming");
      pill.draggable = false; // so the mouse selects the text being typed
      const field = pill.createEl("input", { type: "text", cls: "odd-table-pill-input" });
      field.value = opt.name;
      field.size = Math.max(4, opt.name.length + 1);
      let done = false;
      const finish = (save: boolean) => {
        if (done) return;
        done = true;
        const v = field.value.trim();
        if (save && v && v !== opt.name)
          setOptions((opts) => opts.map((o) => (o.id === opt.id ? { ...o, name: v } : o)));
        else drawPills();
      };
      field.addEventListener("input", () => (field.size = Math.max(4, field.value.length + 1)));
      field.addEventListener("keydown", (e) => {
        if (e.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
          input.focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      });
      field.addEventListener("blur", () => finish(true));
      field.focus();
      field.select();
    };

    const remove = (opt: TagOption) => {
      const used = host.table.rows.filter((r) => {
        const v = r.cells[colId];
        return Array.isArray(v) && v.includes(opt.id);
      }).length;
      const doIt = () => setOptions((opts) => opts.filter((o) => o.id !== opt.id));
      if (!used) return doIt();
      confirmDialog(host.app, {
        title: "Delete tag?",
        text: `“${opt.name}” is used in ${plural(used, "row")}. It will be removed from ${used === 1 ? "it" : "them"}.`,
        confirm: "Delete",
        onConfirm: doIt
      });
    };

    // Dragging a pill onto another one moves it there: that order is used to sort and group.
    let dragged: string | null = null;
    const clearDropMarks = () => {
      for (const el of Array.from(pills.querySelectorAll(".is-drop-before, .is-drop-after"))) {
        el.removeClass("is-drop-before", "is-drop-after");
      }
    };
    const makeDraggable = (pill: HTMLElement, opt: TagOption) => {
      pill.draggable = true;
      const after = (e: DragEvent) => {
        const r = pill.getBoundingClientRect();
        return e.clientX > r.left + r.width / 2;
      };
      pill.addEventListener("dragstart", (e) => {
        dragged = opt.id;
        pill.addClass("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", opt.name);
        }
      });
      pill.addEventListener("dragend", () => {
        dragged = null;
        pill.removeClass("is-dragging");
        clearDropMarks();
      });
      pill.addEventListener("dragover", (e) => {
        if (!dragged || dragged === opt.id) return;
        e.preventDefault();
        clearDropMarks();
        pill.addClass(after(e) ? "is-drop-after" : "is-drop-before");
      });
      pill.addEventListener("dragleave", () => pill.removeClass("is-drop-before", "is-drop-after"));
      pill.addEventListener("drop", (e) => {
        const id = dragged;
        if (!id || id === opt.id) return;
        e.preventDefault();
        dragged = null;
        setOptions((opts) => moveOption(opts, id, opt.id, after(e)));
      });
    };

    const drawPills = () => {
      pills.empty();
      for (const opt of col()?.options ?? []) {
        const pill = pills.createSpan({ cls: "odd-table-pill odd-table-edit-pill" });
        pill.dataset.color = opt.color;
        makeDraggable(pill, opt);
        const swatch = pill.createSpan({ cls: "odd-table-swatch", attr: { "aria-label": "Change colour" } });
        swatch.addEventListener("click", () => {
          paletteFor = paletteFor === opt.id ? null : opt.id;
          drawPalette();
        });
        const label = pill.createSpan({ cls: "odd-table-pill-name", text: opt.name });
        label.setAttr("aria-label", "Double-click to rename");
        label.addEventListener("dblclick", () => rename(pill, opt));
        const x = pill.createSpan({ cls: "odd-table-pill-remove", attr: { "aria-label": "Delete tag" } });
        setIcon(x, "x");
        x.addEventListener("click", () => remove(opt));
      }
      input.placeholder = col()?.options.length ? "Add…" : "Type tags, separated by commas";
      drawPalette();
    };

    /** Adds the names typed so far. While typing, the part after the last , or ; stays in the box. */
    const addTyped = (all: boolean) => {
      const parts = input.value.split(/[,;]/);
      const rest = all ? "" : (parts.pop() ?? "");
      const names = parts.map((p) => p.trim()).filter(Boolean);
      input.value = rest.trimStart();
      if (!names.length) return;
      setOptions((opts) => {
        for (const n of names) {
          if (opts.some((o) => o.name.toLowerCase() === n.toLowerCase())) continue;
          opts.push({ id: newOptionId(opts), name: n, color: nextTagColor(opts) });
        }
        return opts;
      });
    };
    input.addEventListener("input", () => {
      if (/[,;]/.test(input.value)) addTyped(false);
    });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.key !== "Enter") return;
      e.preventDefault();
      if (input.value.trim()) addTyped(true);
      else pop.close();
    });
    plus.addEventListener("click", () => {
      if (input.value.trim()) addTyped(true);
      input.focus();
    });

    const single = tagsEl.createDiv({ cls: "odd-table-colpop-toggle" });
    single.createSpan({ text: "One tag per row" });
    const toggle = single.createDiv({ cls: "checkbox-container" });
    toggle.toggleClass("is-enabled", c.single);
    toggle.addEventListener("click", () => {
      const cur = col();
      if (!cur) return;
      const apply = (on: boolean) => {
        host.edit(() => updateColumn(host.table, { ...cur, single: on }));
        toggle.toggleClass("is-enabled", on);
      };
      if (cur.single) return apply(false);
      const several = host.table.rows.filter((r) => {
        const v = r.cells[colId];
        return Array.isArray(v) && v.length > 1;
      }).length;
      if (!several) return apply(true);
      confirmDialog(host.app, {
        title: "One tag per row?",
        text: `${plural(several, "row")} ${several === 1 ? "has" : "have"} several tags. Only the first tag of each will be kept; the others are removed.`,
        confirm: "Keep one tag",
        onConfirm: () => apply(true)
      });
    });

    drawPills();
  };

  drawTypes();
  drawLines();
  drawTags();
  name.focus();
  name.select();
}
