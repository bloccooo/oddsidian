// "Edit column" / "New column" dialog: name, type, and for tags columns the list of options.
import { type App, Modal, Setting } from "obsidian";
import {
  COLUMN_TYPES,
  type Column,
  type ColumnType,
  TAG_COLORS,
  type TagOption,
  newOptionId,
  nextTagColor
} from "./model";

export const TYPE_LABELS: Record<ColumnType, string> = {
  text: "Text",
  longtext: "Long text",
  checkbox: "Checkbox",
  tags: "Tags",
  date: "Date"
};

export const TYPE_ICONS: Record<ColumnType, string> = {
  text: "text",
  longtext: "align-left",
  checkbox: "check-square",
  tags: "tags",
  date: "calendar"
};

const TYPE_DESCS: Record<ColumnType, string> = {
  text: "One line. **Bold**, *italic* and [[links]] work.",
  longtext: "Several lines, opened in a small editor when you click the cell.",
  checkbox: "A box to tick.",
  tags: "Pick from a list of coloured options.",
  date: "A day, picked from a calendar."
};

export const COLOR_LABELS: Record<string, string> = {
  gray: "Gray",
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  cyan: "Cyan",
  blue: "Blue",
  purple: "Purple",
  pink: "Pink"
};

export function createPill(parent: HTMLElement, option: Pick<TagOption, "name" | "color">): HTMLElement {
  const pill = parent.createSpan({ cls: "odd-table-pill", text: option.name || "Untitled" });
  pill.dataset.color = option.color;
  return pill;
}

export class ColumnModal extends Modal {
  private draft: Column;
  private readonly originalType: ColumnType | null;
  private focusOption: string | null = null;

  constructor(
    app: App,
    column: Column,
    private isNew: boolean,
    private onSave: (column: Column) => void
  ) {
    super(app);
    this.draft = structuredClone(column);
    this.originalType = isNew ? null : column.type;
  }

  override onOpen() {
    this.modalEl.addClass("odd-table-column-modal");
    this.setTitle(this.isNew ? "New column" : "Edit column");
    this.draw();
  }

  private draw() {
    const el = this.contentEl;
    el.empty();
    const d = this.draft;

    new Setting(el).setName("Name").addText((t) => {
      t.setPlaceholder("Column name").setValue(d.name);
      t.onChange((v) => (d.name = v));
      t.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          this.save();
        }
      });
      if (!this.focusOption) window.setTimeout(() => t.inputEl.focus(), 0);
    });

    const changed = this.originalType !== null && this.originalType !== d.type;
    new Setting(el)
      .setName("Type")
      .setDesc(changed ? "Existing values will be converted when you save." : TYPE_DESCS[d.type])
      .addDropdown((dd) => {
        for (const type of COLUMN_TYPES) dd.addOption(type, TYPE_LABELS[type]);
        dd.setValue(d.type).onChange((v) => {
          d.type = v as ColumnType;
          this.draw();
        });
      });

    if (d.type === "tags") this.drawOptions(el);

    new Setting(el)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText(this.isNew ? "Add column" : "Save")
          .setCta()
          .onClick(() => this.save())
      );
  }

  private drawOptions(el: HTMLElement) {
    const d = this.draft;
    new Setting(el)
      .setName("One tag per row")
      .setDesc("Off: a row can have several tags.")
      .addToggle((t) => t.setValue(d.single).onChange((v) => (d.single = v)));

    new Setting(el).setName("Options").setHeading();
    if (!d.options.length) {
      new Setting(el).setDesc("No options yet. Add some here, or type a new one in a cell.");
    }
    d.options.forEach((opt, i) => {
      const s = new Setting(el).setClass("odd-table-option-setting");
      s.nameEl.empty();
      const pill = createPill(s.nameEl, opt);
      s.addText((t) => {
        t.setPlaceholder("Option name").setValue(opt.name);
        t.onChange((v) => {
          opt.name = v;
          pill.setText(v || "Untitled");
        });
        if (this.focusOption === opt.id) window.setTimeout(() => t.inputEl.focus(), 0);
      });
      s.addDropdown((dd) => {
        for (const c of TAG_COLORS) dd.addOption(c, COLOR_LABELS[c] ?? c);
        dd.setValue(opt.color).onChange((v) => {
          opt.color = v as TagOption["color"];
          pill.dataset.color = v;
        });
      });
      s.addExtraButton((b) =>
        b
          .setIcon("arrow-up")
          .setTooltip("Move up")
          .setDisabled(i === 0)
          .onClick(() => this.moveOption(i, -1))
      );
      s.addExtraButton((b) =>
        b
          .setIcon("arrow-down")
          .setTooltip("Move down")
          .setDisabled(i === d.options.length - 1)
          .onClick(() => this.moveOption(i, 1))
      );
      s.addExtraButton((b) =>
        b
          .setIcon("trash-2")
          .setTooltip("Delete option (removes it from every row)")
          .onClick(() => {
            d.options.splice(i, 1);
            this.focusOption = null;
            this.draw();
          })
      );
    });
    new Setting(el).addButton((b) =>
      b.setButtonText("Add an option").onClick(() => {
        const opt: TagOption = { id: newOptionId(d.options), name: "", color: nextTagColor(d.options) };
        d.options.push(opt);
        this.focusOption = opt.id;
        this.draw();
      })
    );
  }

  private moveOption(i: number, delta: number) {
    const opts = this.draft.options;
    const [opt] = opts.splice(i, 1);
    if (opt) opts.splice(i + delta, 0, opt);
    this.focusOption = null;
    this.draw();
  }

  private save() {
    const d = this.draft;
    d.name = d.name.trim() || TYPE_LABELS[d.type];
    d.options = d.options.filter((o) => o.name.trim()).map((o) => ({ ...o, name: o.name.trim() }));
    this.onSave(d);
    this.close();
  }
}
