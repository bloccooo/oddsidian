// The sketch window: header (ratio, side panel, Cancel, Insert/Save), canvas with the floating
// tool strip, and the side panel (inspector + shape list). Owns the keyboard.
import { loadLocal } from "@oddsidian/shared/obsidian";
import { type App, Modal, Notice, Scope } from "obsidian";
import { confirmDiscard } from "../confirm";
import { RATIOS, type Ratio, type Sketch, validRatio } from "../sketch/model";
import { Board } from "./board";
import { buildInspector, type Inspector } from "./inspector";
import { buildLayers } from "./layers";
import { EditorState } from "./state";
import { TOOLS, buildToolStrip, iconButton } from "./tools";

const PANEL_KEY = "odd-sketch:panel";
const CUSTOM = "custom";
const ratioText = (r: Ratio) => `${r.w}:${r.h}`;

export interface SketchModalOptions {
  sketch: Sketch;
  /** "Insert" for a new sketch, "Save" when editing one. */
  action: string;
  save: (sketch: Sketch) => Promise<void>;
}

export class SketchModal extends Modal {
  private readonly state: EditorState;
  private board: Board | null = null;
  private inspector: Inspector | null = null;
  private closing = false;
  private saving = false;

  constructor(
    app: App,
    private readonly options: SketchModalOptions
  ) {
    super(app);
    this.state = new EditorState(options.sketch);
    if (options.sketch.shapes.length) this.state.tool = "select";
    // Our own keyboard: Esc steps back before closing, and app shortcuts stay out of the way.
    this.scope = new Scope();
    this.scope.register([], "Escape", () => {
      this.escape();
      return false;
    });
  }

  override onOpen() {
    this.modalEl.addClass("odd-sketch-modal");
    const { contentEl } = this;
    const header = contentEl.createDiv({ cls: "odd-sketch-header" });
    const body = contentEl.createDiv({ cls: "odd-sketch-body" });
    const area = body.createDiv({ cls: "odd-sketch-area" });
    const panel = body.createDiv({ cls: "odd-sketch-panel" });

    const updateRatio = this.buildRatio(header);
    header.createDiv({ cls: "odd-sketch-spacer" });
    const toggle = iconButton(header, "panel-right", "Show or hide the side panel", () => {
      panel.toggle(!panel.isShown());
      this.app.saveLocalStorage(PANEL_KEY, panel.isShown() ? "shown" : "hidden");
      toggle.toggleClass("is-active", panel.isShown());
    });
    const shown = loadLocal(this.app, PANEL_KEY, "shown") === "shown";
    panel.toggle(shown);
    toggle.toggleClass("is-active", shown);
    header.createEl("button", { text: "Cancel" }).onclick = () => this.close();
    const save = header.createEl("button", { text: this.options.action, cls: "mod-cta" });
    save.setAttribute("aria-label", `${this.options.action} (⌘Enter)`);
    save.onclick = () => void this.save();

    const board = new Board(area, this.state);
    this.board = board;
    const updateTools = buildToolStrip(area, this.state);
    const inspector = buildInspector(panel, this.state);
    this.inspector = inspector;
    const updateLayers = buildLayers(panel, this.state);

    const update = () => {
      board.render();
      updateTools();
      inspector.update();
      updateLayers();
      updateRatio();
      // A redrawn list or palette takes the focused button with it: keep the shortcuts working.
      if (!this.modalEl.contains(document.activeElement)) this.modalEl.focus();
    };
    this.state.onChange(update);
    update();

    this.modalEl.tabIndex = -1;
    this.modalEl.addEventListener("keydown", (e) => this.keydown(e));
    window.setTimeout(() => this.modalEl.focus(), 0);
  }

  override onClose() {
    this.board?.destroy();
    this.contentEl.empty();
  }

  /** The × button, a click outside and Cancel all come here: ask before losing a drawing. */
  override close() {
    this.finishPending();
    if (this.closing || !this.state.dirty) {
      super.close();
      return;
    }
    void confirmDiscard(this.app, "Discard your changes?", "What you drew won't be saved.", "Keep drawing").then(
      (discard) => {
        if (!discard) return;
        this.closing = true;
        super.close();
      }
    );
  }

  private buildRatio(header: HTMLElement): () => void {
    const select = header.createEl("select", { cls: "dropdown", attr: { "aria-label": "Canvas shape" } });
    const custom = header.createDiv({ cls: "odd-sketch-ratio-custom" });
    const number = (label: string) =>
      custom.createEl("input", { attr: { type: "number", min: "1", step: "1", "aria-label": label } });
    const w = number("Ratio width");
    custom.createSpan({ text: ":" });
    const h = number("Ratio height");
    custom.hide();

    const apply = () => {
      const ratio = validRatio(Number(w.value), Number(h.value));
      if (ratio) this.state.setRatio(ratio);
    };
    w.addEventListener("change", apply);
    h.addEventListener("change", apply);
    select.addEventListener("change", () => {
      if (select.value === CUSTOM) {
        custom.show();
        w.focus();
        return;
      }
      custom.hide();
      const ratio = RATIOS.find((r) => ratioText(r) === select.value);
      if (ratio) this.state.setRatio(ratio);
    });

    return () => {
      const { ratio } = this.state.sketch;
      const text = ratioText(ratio);
      const preset = RATIOS.some((r) => ratioText(r) === text);
      select.empty();
      for (const r of RATIOS) select.createEl("option", { value: ratioText(r), text: ratioText(r) });
      select.createEl("option", { value: CUSTOM, text: preset ? "Custom…" : `Custom (${text})` });
      select.value = preset && !custom.isShown() ? text : CUSTOM;
      if (!preset) custom.show();
      w.value = String(ratio.w);
      h.value = String(ratio.h);
    };
  }

  /** Keeps the text being typed and the path being drawn. */
  private finishPending() {
    this.board?.commitText();
    this.state.finishPath();
  }

  private escape() {
    if (this.inspector?.closePopovers()) return;
    if (this.board?.commitText()) return;
    if (this.board?.cancel()) return;
    if (this.state.finishPath()) return;
    if (this.state.stopEditing()) return;
    if (this.state.selection.size) this.state.select([]);
    else this.close();
  }

  private keydown(e: KeyboardEvent) {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (mod && key === "enter") {
      e.preventDefault();
      void this.save();
      return;
    }
    if ((e.target as HTMLElement).closest("textarea, input:not([type=range]):not([type=checkbox]), select")) return;
    if (this.board?.keydown(e)) {
      e.preventDefault();
      return;
    }
    const { state } = this;
    const nudge: Record<string, [number, number]> = {
      arrowleft: [-1, 0],
      arrowright: [1, 0],
      arrowup: [0, -1],
      arrowdown: [0, 1]
    };
    if (mod && key === "z") e.shiftKey ? state.redo() : state.undo();
    else if (mod && key === "y") state.redo();
    else if (mod && key === "d") state.duplicate();
    else if (mod && key === "c") state.copy();
    else if (mod && key === "x") state.cut();
    else if (mod && key === "v") state.paste();
    else if (mod && key === "g") e.shiftKey ? state.ungroup() : state.group();
    else if (mod && key === "a") {
      state.setTool("select");
      state.select(state.sketch.shapes.filter((s) => !s.hidden).map((s) => s.id));
    } else if (mod && key === "]") state.step(1);
    else if (mod && key === "[") state.step(-1);
    else if (!mod && (key === "backspace" || key === "delete")) state.remove();
    else if (!mod && nudge[key]) {
      const by = e.shiftKey ? 20 : 2;
      state.nudge(nudge[key][0] * by, nudge[key][1] * by);
    } else {
      const tool = !mod && !e.altKey ? TOOLS.find((t) => t.key === key && Boolean(t.shift) === e.shiftKey) : undefined;
      if (!tool) return;
      state.setTool(tool.tool);
    }
    e.preventDefault();
  }

  private async save() {
    if (this.saving) return;
    this.finishPending();
    if (!this.state.sketch.shapes.some((s) => !s.hidden)) {
      new Notice("Draw something first (or Cancel).");
      return;
    }
    this.saving = true;
    try {
      await this.options.save(this.state.sketch);
      this.closing = true;
      this.close();
    } catch (e) {
      // The window stays open, so nothing is lost.
      console.error("[odd-sketch]", e);
      new Notice("Couldn't save your sketch. It's still here: try again.", 10_000);
    } finally {
      this.saving = false;
    }
  }
}
