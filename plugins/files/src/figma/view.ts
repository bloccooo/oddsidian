import { FIGMA_VIEW_TYPE } from "@oddsidian/shared";
import { ButtonComponent, Modal, Notice, Setting, TextFileView, type App } from "obsidian";
import { type FigmaLink, figmaEmbedUrl, isFigmaUrl, parseFigmaFile, serializeFigmaFile } from "./file";
import { FIGMA_HINT, renderFigmaFrame } from "./frame";

export { FIGMA_VIEW_TYPE };

/** Shows a `.figma` link file: its name, buttons, and Figma's live embed of the design. */
export class FigmaView extends TextFileView {
  private link: FigmaLink = { name: "", url: "" };
  /** The embed loaded on request in this tab (previews aren't loaded until asked: they're heavy). */
  private loadedEmbed: string | null = null;

  constructor(leaf: ConstructorParameters<typeof TextFileView>[0]) {
    super(leaf);
  }

  override getViewType() {
    return FIGMA_VIEW_TYPE;
  }

  override getIcon() {
    return "figma";
  }

  override getDisplayText() {
    return this.file?.basename ?? "Figma";
  }

  override async onOpen() {
    await super.onOpen();
    // Back online (or offline) while the preview is shown: show the frame (or the message) again.
    const refresh = () => this.loadedEmbed && this.render();
    this.registerDomEvent(window, "online", refresh);
    this.registerDomEvent(window, "offline", refresh);
  }

  override getViewData() {
    return serializeFigmaFile(this.link);
  }

  override setViewData(data: string) {
    this.link = parseFigmaFile(data);
    this.render();
  }

  override clear() {
    this.link = { name: "", url: "" };
    this.loadedEmbed = null;
    this.contentEl.empty();
  }

  private render() {
    const el = this.contentEl;
    el.empty();
    el.addClass("odd-figma-view");
    const card = el.createDiv({ cls: "odd-figma-card" });
    card.createDiv({ cls: "odd-figma-title", text: this.link.name || this.file?.basename || "Figma" });
    const valid = isFigmaUrl(this.link.url);
    if (valid) card.createDiv({ cls: "odd-figma-url", text: this.link.url });
    else card.createDiv({ cls: "odd-figma-url mod-warning", text: "This link has no valid Figma address yet." });

    const buttons = card.createDiv({ cls: "odd-figma-buttons" });
    if (valid) {
      new ButtonComponent(buttons)
        .setButtonText("Open in Figma")
        .setCta()
        .onClick(() => window.open(this.link.url));
      new ButtonComponent(buttons).setButtonText("Copy link").onClick(() => {
        navigator.clipboard.writeText(this.link.url).then(
          () => new Notice("Link copied."),
          (e) => {
            console.error("[odd-files] copy failed", e);
            new Notice("Couldn't copy the link.");
          }
        );
      });
    }
    new ButtonComponent(buttons).setButtonText("Edit").onClick(() => {
      new FigmaLinkModal(this.app, "Edit Figma link", this.link, (next) => {
        this.link = next;
        this.requestSave();
        this.render();
      }).open();
    });

    const embed = figmaEmbedUrl(this.link.url);
    if (embed) this.renderPreview(el, embed);
  }

  private renderPreview(el: HTMLElement, embed: string) {
    if (this.loadedEmbed !== embed) {
      const placeholder = el.createDiv({ cls: "odd-figma-embed odd-figma-placeholder" });
      new ButtonComponent(placeholder)
        .setButtonText("Load preview")
        .setIcon("eye")
        .onClick(() => {
          this.loadedEmbed = embed;
          placeholder.remove();
          this.renderPreview(el, embed);
        });
      return;
    }
    renderFigmaFrame(el, embed, this.link.name || "Figma", "odd-figma-embed", () => this.render());
    el.createDiv({ cls: "odd-figma-hint", text: FIGMA_HINT });
  }
}

/** Asks for a Figma URL and a name. Used for creating and editing links. */
export class FigmaLinkModal extends Modal {
  constructor(
    app: App,
    private readonly heading: string,
    private readonly initial: FigmaLink,
    private readonly onDone: (link: FigmaLink) => void,
    private readonly suggestName?: (url: string) => string
  ) {
    super(app);
  }

  override onOpen() {
    const link = { ...this.initial };
    this.setTitle(this.heading);
    let nameInput: HTMLInputElement | null = null;
    let nameTouched = !!link.name;
    new Setting(this.contentEl).setName("Figma link").addText((t) => {
      t.setPlaceholder("https://www.figma.com/design/…")
        .setValue(link.url)
        .onChange((v) => {
          link.url = v.trim();
          if (!nameTouched && this.suggestName && nameInput) {
            link.name = this.suggestName(link.url);
            nameInput.value = link.name;
          }
        });
      t.inputEl.addClass("odd-figma-url-input");
      window.setTimeout(() => t.inputEl.focus(), 0);
    });
    new Setting(this.contentEl).setName("Name").addText((t) => {
      nameInput = t.inputEl;
      t.setValue(link.name).onChange((v) => {
        nameTouched = true;
        link.name = v;
      });
    });
    const submit = () => {
      if (!isFigmaUrl(link.url)) {
        new Notice("That doesn't look like a Figma link (https://www.figma.com/…).");
        return;
      }
      this.close();
      this.onDone({ name: link.name.trim(), url: link.url });
    };
    this.scope.register([], "Enter", (e) => {
      e.preventDefault();
      submit();
    });
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Save").setCta().onClick(submit));
  }

  override onClose() {
    this.contentEl.empty();
  }
}
