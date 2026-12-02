import { type App, Modal, Setting } from "obsidian";
import { attachMentionPicker, mentionablePeople } from "./mentions";

export interface ComposeResult {
  text: string;
  /** Set when the person had no name yet and typed one. */
  name?: string;
  /** "Draw instead" was clicked: start a drawing (the text, if any, goes with it). */
  draw?: boolean;
}

export interface ComposeOptions {
  title: string;
  quote?: string;
  askName: boolean;
  /** Offer "Draw instead" (pictures). */
  canDraw?: boolean;
}

/** Hooks Enter = send, Shift+Enter = new line onto a textarea. */
export function enterSends(area: HTMLTextAreaElement, send: () => void) {
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  });
}

/** The first message of a new thread (and the person's name, the first time). */
export class ComposeModal extends Modal {
  private result: ComposeResult | null = null;

  constructor(
    app: App,
    private readonly opts: ComposeOptions,
    private readonly done: (r: ComposeResult | null) => void
  ) {
    super(app);
  }

  override onOpen() {
    const { contentEl } = this;
    this.setTitle(this.opts.title);
    contentEl.addClass("odd-comment-compose");
    if (this.opts.quote) contentEl.createDiv({ cls: "odd-comment-quote", text: this.opts.quote });

    let name = "";
    if (this.opts.askName) {
      new Setting(contentEl)
        .setName("Your name")
        .setDesc("Shown on your comments. Saved on this computer only.")
        .addText((t) => t.setPlaceholder("Alex").onChange((v) => (name = v.trim())));
    }

    const area = contentEl.createEl("textarea", {
      cls: "odd-comment-input",
      attr: {
        placeholder: mentionablePeople(this.app).length
          ? "Write a comment… (@ to mention someone)"
          : "Write a comment…",
        rows: "4"
      }
    });
    attachMentionPicker(this.app, area);
    const send = (draw = false) => {
      const text = area.value.trim();
      if (!text && !draw) return;
      if (this.opts.askName && !name) {
        contentEl.querySelector<HTMLInputElement>("input")?.focus();
        return;
      }
      this.result = { text, ...(this.opts.askName ? { name } : {}), ...(draw ? { draw: true } : {}) };
      this.close();
    };
    enterSends(area, () => send());

    const buttons = new Setting(contentEl).setDesc("Enter sends, Shift+Enter for a new line.");
    if (this.opts.canDraw) {
      buttons.addButton((b) =>
        b
          .setButtonText("Draw instead")
          .setTooltip("Draw on the picture (your text, if any, goes with the drawing)")
          .onClick(() => send(true))
      );
    }
    buttons
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) =>
        b
          .setButtonText("Comment")
          .setCta()
          .onClick(() => send())
      );
    window.setTimeout(() => {
      if (this.opts.askName) contentEl.querySelector<HTMLInputElement>("input")?.focus();
      else area.focus();
    }, 0);
  }

  override onClose() {
    this.contentEl.empty();
    this.done(this.result);
  }
}

export function compose(app: App, opts: ComposeOptions): Promise<ComposeResult | null> {
  return new Promise((resolve) => new ComposeModal(app, opts, resolve).open());
}

/** Just the name, before a first reply. */
export class NameModal extends Modal {
  private name = "";

  constructor(
    app: App,
    private readonly done: (name: string | null) => void
  ) {
    super(app);
  }

  override onOpen() {
    this.setTitle("What's your name?");
    const save = () => {
      if (this.name) this.close();
    };
    new Setting(this.contentEl)
      .setName("Your name")
      .setDesc("Shown on your comments. Saved on this computer only.")
      .addText((t) => {
        t.setPlaceholder("Alex").onChange((v) => (this.name = v.trim()));
        t.inputEl.addEventListener("keydown", (e) => e.key === "Enter" && save());
        window.setTimeout(() => t.inputEl.focus(), 0);
      });
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Save").setCta().onClick(save));
  }

  override onClose() {
    this.contentEl.empty();
    this.done(this.name || null);
  }
}

export function askName(app: App): Promise<string | null> {
  return new Promise((resolve) => new NameModal(app, resolve).open());
}

/** A yes/no question (Discard? Post it?). Resolves true for `yes`; closing the window is `no`. */
class ChoiceModal extends Modal {
  private answer = false;

  constructor(
    app: App,
    private readonly opts: { title: string; text: string; yes: string; no: string; warning?: boolean },
    private readonly done: (yes: boolean) => void
  ) {
    super(app);
  }

  override onOpen() {
    this.setTitle(this.opts.title);
    new Setting(this.contentEl)
      .setDesc(this.opts.text)
      .addButton((b) => b.setButtonText(this.opts.no).onClick(() => this.close()))
      .addButton((b) => {
        b.setButtonText(this.opts.yes).onClick(() => {
          this.answer = true;
          this.close();
        });
        if (this.opts.warning) b.setWarning();
        else b.setCta();
        window.setTimeout(() => b.buttonEl.focus(), 0);
      });
  }

  override onClose() {
    this.contentEl.empty();
    this.done(this.answer);
  }
}

export function choose(
  app: App,
  opts: { title: string; text: string; yes: string; no: string; warning?: boolean }
): Promise<boolean> {
  return new Promise((resolve) => new ChoiceModal(app, opts, resolve).open());
}
