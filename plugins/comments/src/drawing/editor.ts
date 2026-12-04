// Draw mode on a picture tab: a layer over the picture that takes the pointer, and a toolbar
// (colours, thickness, tools, undo/clear, an optional message, Cancel/Post) at the bottom.
import { type App, FileView, Notice, setIcon } from "obsidian";
import { choose, enterSends } from "../compose";
import { attachMentionPicker, mentionablePeople } from "../mentions";
import { TEXT_LINE_HEIGHT, renderShape, renderShapes, styleText, svgEl } from "./render";
import {
  COLORS,
  COLOR_NAMES,
  type Color,
  type Drawing,
  type Point,
  type Shape,
  clamp01,
  finishPen,
  isTiny,
  normalBox,
  round
} from "./shapes";

type Tool = "pen" | "rect" | "ellipse" | "arrow" | "text";

const TOOLS: { tool: Tool; icon: string; label: string }[] = [
  { tool: "pen", icon: "pencil", label: "Pencil" },
  { tool: "rect", icon: "square", label: "Rectangle" },
  { tool: "ellipse", icon: "circle", label: "Circle" },
  { tool: "arrow", icon: "move-up-right", label: "Arrow" },
  { tool: "text", icon: "type", label: "Text (Enter to place it)" }
];

const COLOR_LABELS: Record<Color, string> = {
  red: "Red",
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  black: "Black",
  white: "White"
};

/** Last choices, kept while Obsidian is open. */
const prefs: { tool: Tool; color: Color; size: number } = { tool: "pen", color: "red", size: 4 };

/** Thickness slider (1–20) → font size on screen, for the text tool. */
const fontPx = (size: number) => 8 + size * 3;
/** A text box drawn by just clicking gets this width (fraction of the picture). */
const DEFAULT_TEXT_WIDTH = 0.3;

export interface DrawSessionHost {
  app: App;
  /** Saves the new thread; false if it didn't happen (e.g. no name given). */
  post(path: string, drawing: Drawing, text: string): Promise<boolean>;
  /** The session is over (posted, cancelled or abandoned). */
  ended(session: DrawSession): void;
}

interface Drag {
  pointer: number;
  tool: Tool;
  start: Point;
  end: Point;
  points: Point[];
  color: Color;
  s: number;
}

interface TextBox {
  fo: SVGForeignObjectElement;
  area: HTMLTextAreaElement;
  a: Point;
  b: Point;
  color: Color;
  s: number;
}

export class DrawSession {
  private shapes: Shape[] = [];
  private undoStack: Shape[][] = [];
  private readonly svg: SVGSVGElement;
  private readonly shapesG: SVGGElement;
  private readonly liveG: SVGGElement;
  private readonly toolbar: HTMLElement;
  private readonly message: HTMLTextAreaElement;
  private readonly buttons = new Map<string, HTMLElement>();
  private drag: Drag | null = null;
  private textBox: TextBox | null = null;
  private done = false;
  private posting = false;
  private readonly onKey = (e: KeyboardEvent) => this.keydown(e);

  constructor(
    private readonly host: DrawSessionHost,
    readonly view: FileView,
    readonly path: string,
    layer: HTMLElement,
    /** The picture's size in pixels (the drawing's coordinate space). */
    private readonly w: number,
    private readonly h: number,
    text: string
  ) {
    this.svg = svgEl(layer, "svg", { class: "odd-drawing-canvas", preserveAspectRatio: "none" });
    this.svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    this.svg.toggleClass("is-text-tool", prefs.tool === "text");
    this.shapesG = svgEl(this.svg, "g");
    this.liveG = svgEl(this.svg, "g", { class: "odd-drawing-live" });
    this.svg.addEventListener("pointerdown", (e) => this.pointerDown(e));
    this.svg.addEventListener("pointermove", (e) => this.pointerMove(e));
    this.svg.addEventListener("pointerup", (e) => this.pointerUp(e));
    this.svg.addEventListener("pointercancel", () => this.cancelDrag());

    view.containerEl.addClass("odd-drawing-host");
    this.toolbar = view.containerEl.createDiv({ cls: "odd-drawing-toolbar" });
    this.message = this.buildToolbar(text);
    view.containerEl.ownerDocument.addEventListener("keydown", this.onKey, true);
    this.refreshButtons();
  }

  /** Something was drawn (or is being typed) that would be lost. */
  get dirty(): boolean {
    return this.shapes.length > 0 || Boolean(this.textBox?.area.value.trim());
  }

  // ------------------------------------------------------------ toolbar

  private buildToolbar(text: string): HTMLTextAreaElement {
    const bar = this.toolbar;
    // Clicking a button mustn't take the focus from a text box being typed in.
    bar.addEventListener("mousedown", (e) => {
      if ((e.target as HTMLElement).closest("button, .clickable-icon")) e.preventDefault();
    });
    const tools = bar.createDiv({ cls: "odd-drawing-tools" });

    const colors = tools.createDiv({ cls: "odd-drawing-group" });
    for (const c of COLOR_NAMES) {
      const b = colors.createEl("button", { cls: "odd-drawing-swatch", attr: { "aria-label": COLOR_LABELS[c] } });
      b.style.setProperty("--swatch", COLORS[c]);
      b.onclick = () => this.setColor(c);
      this.buttons.set(`color:${c}`, b);
    }

    const toolGroup = tools.createDiv({ cls: "odd-drawing-group" });
    for (const t of TOOLS) {
      const b = toolGroup.createDiv({ cls: "clickable-icon odd-drawing-tool", attr: { "aria-label": t.label } });
      setIcon(b, t.icon);
      b.onclick = () => this.setTool(t.tool);
      this.buttons.set(`tool:${t.tool}`, b);
    }

    const sizeGroup = tools.createDiv({ cls: "odd-drawing-group" });
    const slider = sizeGroup.createEl("input", {
      cls: "slider odd-drawing-size",
      attr: { type: "range", min: "1", max: "20", step: "1", "aria-label": "Thickness (text: size)" }
    });
    slider.value = String(prefs.size);
    slider.addEventListener("input", () => {
      prefs.size = Number(slider.value);
      this.restyleTextBox();
    });

    const edit = tools.createDiv({ cls: "odd-drawing-group" });
    const undo = edit.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Undo (Ctrl/Cmd+Z)" } });
    setIcon(undo, "undo-2");
    undo.onclick = () => this.undo();
    this.buttons.set("undo", undo);
    const clear = edit.createDiv({ cls: "clickable-icon", attr: { "aria-label": "Clear everything" } });
    setIcon(clear, "eraser");
    clear.onclick = () => this.clear();
    this.buttons.set("clear", clear);

    const send = bar.createDiv({ cls: "odd-drawing-send" });
    const area = send.createEl("textarea", {
      cls: "odd-drawing-message",
      attr: {
        rows: "1",
        placeholder: mentionablePeople(this.host.app).length
          ? "Add a message (@ to mention someone)…"
          : "Add a message…"
      }
    });
    area.value = text;
    attachMentionPicker(this.host.app, area);
    enterSends(area, () => void this.post());
    const cancel = send.createEl("button", { text: "Cancel" });
    cancel.onclick = () => void this.cancel();
    const post = send.createEl("button", { text: "Post", cls: "mod-cta" });
    post.onclick = () => void this.post();
    this.buttons.set("post", post);
    return area;
  }

  private setColor(c: Color) {
    prefs.color = c;
    this.restyleTextBox();
    this.refreshButtons();
  }

  private setTool(t: Tool) {
    this.commitText();
    prefs.tool = t;
    this.svg.toggleClass("is-text-tool", t === "text");
    this.refreshButtons();
  }

  private refreshButtons() {
    for (const c of COLOR_NAMES) this.buttons.get(`color:${c}`)?.toggleClass("is-active", prefs.color === c);
    for (const t of TOOLS) this.buttons.get(`tool:${t.tool}`)?.toggleClass("is-active", prefs.tool === t.tool);
    this.buttons.get("undo")?.toggleClass("is-disabled", !this.undoStack.length);
    this.buttons.get("clear")?.toggleClass("is-disabled", !this.shapes.length);
    this.buttons.get("post")?.toggleAttribute("disabled", this.posting);
  }

  // ------------------------------------------------------------ shapes

  private change(next: Shape[]) {
    this.undoStack.push(this.shapes);
    this.shapes = next;
    this.shapesG.empty();
    renderShapes(this.shapesG, this.shapes, this.w, this.h);
    this.refreshButtons();
  }

  private undo() {
    if (this.textBox) {
      this.cancelText();
      return;
    }
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.shapes = prev;
    this.shapesG.empty();
    renderShapes(this.shapesG, this.shapes, this.w, this.h);
    this.refreshButtons();
  }

  private clear() {
    this.cancelText();
    if (this.shapes.length) this.change([]);
  }

  /** Width of the picture on screen, to turn on-screen sizes into fractions of it. */
  private screenWidth(): number {
    return this.svg.getBoundingClientRect().width || this.w;
  }

  private strokeFraction(): number {
    return round(prefs.size / this.screenWidth()) || 0.0001;
  }

  private fontFraction(): number {
    return round(fontPx(prefs.size) / this.screenWidth()) || 0.0001;
  }

  private pointOf(e: PointerEvent): Point {
    const r = this.svg.getBoundingClientRect();
    return [clamp01((e.clientX - r.left) / (r.width || 1)), clamp01((e.clientY - r.top) / (r.height || 1))];
  }

  // ------------------------------------------------------------ pointer

  private pointerDown(e: PointerEvent) {
    if (e.button !== 0 || this.drag || this.done) return;
    e.preventDefault();
    this.commitText();
    const p = this.pointOf(e);
    const tool = prefs.tool;
    this.drag = {
      pointer: e.pointerId,
      tool,
      start: p,
      end: p,
      points: [p],
      color: prefs.color,
      s: tool === "text" ? this.fontFraction() : this.strokeFraction()
    };
    this.svg.setPointerCapture(e.pointerId);
    this.drawLive();
  }

  private pointerMove(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    // Pen strokes keep every sample the browser has (smoother lines on fast moves).
    const events = d.tool === "pen" && e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const p = this.pointOf(ev);
      d.end = p;
      if (d.tool === "pen") d.points.push(p);
    }
    this.drawLive();
  }

  private pointerUp(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.pointer) return;
    this.drag = null;
    this.liveG.empty();
    if (d.tool === "pen") {
      this.change([...this.shapes, { t: "pen", c: d.color, s: d.s, p: finishPen(d.points) }]);
    } else if (d.tool === "text") {
      this.openText(d.start, d.end, d.color, d.s);
    } else if (!isTiny(d.start, d.end)) {
      const box =
        d.tool === "arrow"
          ? { a: [round(d.start[0]), round(d.start[1])] as Point, b: [round(d.end[0]), round(d.end[1])] as Point }
          : normalBox(d.start, d.end);
      this.change([...this.shapes, { t: d.tool, c: d.color, s: d.s, ...box }]);
    }
  }

  private cancelDrag() {
    this.drag = null;
    this.liveG.empty();
  }

  /** The shape being drawn, redrawn on every move. */
  private drawLive() {
    const d = this.drag;
    this.liveG.empty();
    if (!d) return;
    if (d.tool === "pen") {
      renderShape(this.liveG, { t: "pen", c: d.color, s: d.s, p: d.points }, this.w, this.h);
    } else if (d.tool === "text") {
      const { a, b } = normalBox(d.start, d.end);
      svgEl(this.liveG, "rect", {
        class: "odd-drawing-text-frame",
        x: a[0] * this.w,
        y: a[1] * this.h,
        width: (b[0] - a[0]) * this.w,
        height: (b[1] - a[1]) * this.h
      });
    } else {
      renderShape(this.liveG, { t: d.tool, c: d.color, s: d.s, a: d.start, b: d.end }, this.w, this.h);
    }
  }

  // ------------------------------------------------------------ text

  /** A text box where the drag was (or a default width for a click); Enter stamps it. */
  private openText(start: Point, end: Point, color: Color, s: number) {
    let { a, b } = normalBox(start, end);
    if (b[0] - a[0] < 0.02) {
      const width = DEFAULT_TEXT_WIDTH;
      const x = Math.min(a[0], Math.max(0, 1 - width));
      a = [round(x), a[1]];
      b = [round(Math.min(1, x + width)), b[1]];
    }
    const fo = svgEl(this.svg, "foreignObject", {
      x: a[0] * this.w,
      y: a[1] * this.h,
      width: (b[0] - a[0]) * this.w,
      height: s * this.w * TEXT_LINE_HEIGHT
    });
    const doc = this.svg.ownerDocument;
    const area = doc.createElementNS("http://www.w3.org/1999/xhtml", "textarea") as HTMLTextAreaElement;
    area.className = "odd-drawing-text odd-drawing-text-input";
    area.rows = 1;
    area.placeholder = "Type, then Enter";
    fo.appendChild(area);
    this.textBox = { fo, area, a, b, color, s };
    this.restyleTextBox();
    area.addEventListener("input", () => this.growText());
    area.addEventListener("pointerdown", (e) => e.stopPropagation());
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.commitText();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.cancelText();
      }
    });
    window.setTimeout(() => area.focus(), 0);
  }

  /** Colour or size changed while typing: the text box follows. */
  private restyleTextBox() {
    const box = this.textBox;
    if (!box) return;
    box.color = prefs.color;
    box.s = this.fontFraction();
    styleText(box.area, { c: box.color, s: box.s }, this.w);
    this.growText();
  }

  private growText() {
    const box = this.textBox;
    if (!box) return;
    box.area.style.height = "auto";
    const height = Math.max(box.area.scrollHeight, box.s * this.w * TEXT_LINE_HEIGHT);
    box.area.style.height = `${height}px`;
    box.fo.setAttribute("height", String(height));
  }

  /** Stamps the text being typed (nothing if it's empty). */
  private commitText() {
    const box = this.textBox;
    if (!box) return;
    this.textBox = null;
    const text = box.area.value.replace(/\s+$/, "");
    const height = box.area.scrollHeight;
    box.fo.remove();
    if (!text.trim()) return;
    const b: Point = [box.b[0], round(Math.min(1, box.a[1] + height / this.h))];
    this.change([...this.shapes, { t: "text", c: box.color, s: box.s, a: box.a, b, text }]);
  }

  private cancelText() {
    this.textBox?.fo.remove();
    this.textBox = null;
  }

  // ------------------------------------------------------------ keys

  private keydown(e: KeyboardEvent) {
    if (this.done || this.host.app.workspace.getActiveViewOfType(FileView) !== this.view) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("textarea, input, .modal-container")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      void this.cancel();
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.stopPropagation();
      this.undo();
    }
  }

  // ------------------------------------------------------------ ending

  private drawing(): Drawing {
    return { w: this.w, h: this.h, shapes: this.shapes };
  }

  async post() {
    if (this.posting || this.done) return;
    this.commitText();
    if (!this.shapes.length) {
      new Notice("Draw something first (or Cancel).");
      return;
    }
    this.posting = true;
    this.refreshButtons();
    let ok = false;
    try {
      ok = await this.host.post(this.path, this.drawing(), this.message.value.trim());
    } catch (e) {
      // Keep the drawing on screen so it can be posted again.
      console.error("[odd-comments]", e);
      new Notice(`Couldn't post your drawing: ${e instanceof Error ? e.message : String(e)}`, 10_000);
    } finally {
      this.posting = false;
    }
    if (ok) this.end();
    else this.refreshButtons();
  }

  async cancel() {
    if (this.done) return;
    if (this.dirty) {
      const discard = await choose(this.host.app, {
        title: "Discard this drawing?",
        text: "What you drew won't be saved.",
        yes: "Discard",
        no: "Keep drawing",
        warning: true
      });
      if (!discard) return;
    }
    this.end();
  }

  /**
   * The tab was closed or now shows another file. The drawing can still be posted (it doesn't
   * need the tab), so ask instead of losing it.
   */
  async abandon() {
    if (this.done) return;
    this.commitText();
    const dirty = this.dirty;
    const drawing = this.drawing();
    const text = this.message.value.trim();
    this.end();
    if (!dirty) return;
    const name = this.path.split("/").pop() ?? this.path;
    const post = await choose(this.host.app, {
      title: "Your drawing wasn't posted",
      text: `You left ${name} while drawing on it.`,
      yes: "Post it",
      no: "Discard"
    });
    if (post) await this.host.post(this.path, drawing, text);
  }

  /** Removes the layer, the toolbar and the key handler. */
  end() {
    if (this.done) return;
    this.done = true;
    this.svg.remove();
    this.toolbar.remove();
    this.view.containerEl.removeClass("odd-drawing-host");
    this.view.containerEl.ownerDocument.removeEventListener("keydown", this.onKey, true);
    for (const el of Array.from(document.body.querySelectorAll(".odd-mention-picker"))) el.remove();
    this.host.ended(this);
  }
}
