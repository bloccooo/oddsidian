// ![[Design.figma]] inside a note: a small card (name, Open in Figma) and Figma's live preview,
// loaded only when asked (it's heavy). Registered with the other previews in ../embed/previews.ts.
import { ButtonComponent, Component, type App, TFile } from "obsidian";
import { figmaEmbedUrl, isFigmaUrl, parseFigmaFile } from "./file";
import { renderFigmaFrame } from "./frame";

export class FigmaEmbed extends Component {
  private loaded = false;

  constructor(
    private readonly app: App,
    private readonly containerEl: HTMLElement,
    private readonly file: TFile
  ) {
    super();
  }

  override onload() {
    // Clicks on the card shouldn't open the file or move the cursor into the link.
    this.registerDomEvent(this.containerEl, "click", (e) => e.stopPropagation());
    this.registerDomEvent(this.containerEl, "mousedown", (e) => e.stopPropagation());
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f === this.file) void this.loadFile();
      })
    );
    const refresh = () => this.loaded && void this.loadFile();
    this.registerDomEvent(window, "online", refresh);
    this.registerDomEvent(window, "offline", refresh);
  }

  /** Called by Obsidian once the embed is attached. */
  async loadFile() {
    const el = this.containerEl;
    let text: string;
    try {
      text = await this.app.vault.cachedRead(this.file);
    } catch (e) {
      console.error("[odd-files] couldn't read", this.file.path, e);
      el.empty();
      el.createDiv({ cls: "odd-figma-url mod-warning", text: `Couldn't open “${this.file.basename}”.` });
      return;
    }
    const link = parseFigmaFile(text);
    el.empty();
    el.addClass("odd-figma-inline");

    const head = el.createDiv({ cls: "odd-figma-inline-head" });
    head.createSpan({ cls: "odd-figma-inline-title", text: link.name || this.file.basename });
    const buttons = head.createDiv({ cls: "odd-figma-buttons" });
    const valid = isFigmaUrl(link.url);
    if (valid) {
      new ButtonComponent(buttons).setButtonText("Open in Figma").onClick(() => window.open(link.url));
    }
    new ButtonComponent(buttons).setButtonText("Edit").onClick(() => {
      void this.app.workspace.getLeaf(false).openFile(this.file);
    });

    const embed = figmaEmbedUrl(link.url);
    if (!valid || !embed) {
      el.createDiv({ cls: "odd-figma-url mod-warning", text: "This link has no valid Figma address yet." });
      return;
    }
    if (!this.loaded) {
      const placeholder = el.createDiv({ cls: "odd-figma-embed odd-figma-inline-embed odd-figma-placeholder" });
      new ButtonComponent(placeholder)
        .setButtonText("Load preview")
        .setIcon("eye")
        .onClick(() => {
          this.loaded = true;
          void this.loadFile();
        });
      return;
    }
    renderFigmaFrame(
      el,
      embed,
      link.name || "Figma",
      "odd-figma-embed odd-figma-inline-embed",
      () => void this.loadFile()
    );
  }
}
