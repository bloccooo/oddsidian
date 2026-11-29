// ![[Design.figma]] inside a note: a small card (name, Open in Figma) and Figma's live preview,
// loaded only when asked (it's heavy). Registered through Obsidian's private embed registry.
import { ButtonComponent, Component, type App, TFile } from "obsidian";
import { figmaEmbedUrl, isFigmaUrl, parseFigmaFile } from "./file";

interface EmbedContext {
  app: App;
  containerEl: HTMLElement;
}

type EmbedCreator = (ctx: EmbedContext, file: TFile, subpath: string) => Component;

interface EmbedRegistry {
  registerExtension?: (ext: string, creator: EmbedCreator) => void;
  unregisterExtension?: (ext: string) => void;
}

/** Makes ![[x.figma]] show a preview card. Returns the cleanup, or null if Obsidian's registry isn't there. */
export function registerFigmaEmbed(app: App): (() => void) | null {
  const registry = (app as unknown as { embedRegistry?: EmbedRegistry }).embedRegistry;
  if (!registry?.registerExtension || !registry.unregisterExtension) return null;
  try {
    registry.registerExtension("figma", (ctx, file) => new FigmaEmbed(ctx.app ?? app, ctx.containerEl, file));
  } catch {
    console.warn("[odd-file-views] .figma embeds are already handled by another plugin; skipping.");
    return null;
  }
  return () => registry.unregisterExtension?.("figma");
}

class FigmaEmbed extends Component {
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
  }

  /** Called by Obsidian once the embed is attached. */
  async loadFile() {
    const link = parseFigmaFile(await this.app.vault.cachedRead(this.file));
    const el = this.containerEl;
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
    el.createEl("iframe", {
      cls: "odd-figma-embed odd-figma-inline-embed",
      attr: { src: embed, allowfullscreen: "", title: link.name || "Figma" }
    });
  }
}
