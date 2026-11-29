import { ButtonComponent, Modal, Notice, Setting, TextFileView, type App, requestUrl } from "obsidian";
import type FileViewsPlugin from "../main";
import { type FigmaLink, figmaFileKey, figmaNodeId, isFigmaUrl, parseFigmaFile, serializeFigmaFile } from "./file";

export const FIGMA_VIEW_TYPE = "odd-figma";

/** Shows a `.figma` link file: its name, a button to open it, and a thumbnail if a token is set. */
export class FigmaView extends TextFileView {
  private link: FigmaLink = { name: "", url: "" };

  constructor(
    leaf: ConstructorParameters<typeof TextFileView>[0],
    private readonly plugin: FileViewsPlugin
  ) {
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

  override getViewData() {
    return serializeFigmaFile(this.link);
  }

  override setViewData(data: string) {
    this.link = parseFigmaFile(data);
    this.render();
  }

  override clear() {
    this.link = { name: "", url: "" };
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
      new ButtonComponent(buttons).setButtonText("Copy link").onClick(async () => {
        await navigator.clipboard.writeText(this.link.url);
        new Notice("Link copied.");
      });
    }
    new ButtonComponent(buttons).setButtonText("Edit").onClick(() => {
      new FigmaLinkModal(this.app, "Edit Figma link", this.link, (next) => {
        this.link = next;
        this.requestSave();
        this.render();
      }).open();
    });

    if (valid) void this.renderThumbnail(card);
  }

  private async renderThumbnail(card: HTMLElement) {
    const token = this.plugin.figmaToken();
    const key = figmaFileKey(this.link.url);
    if (!key) return;
    const box = card.createDiv({ cls: "odd-figma-thumb" });
    if (!token) {
      box.createDiv({
        cls: "odd-figma-hint",
        text: "Add your Figma token in Settings → Odd File Views to see a preview here."
      });
      return;
    }
    box.setText("Loading preview…");
    try {
      const src = await fetchThumbnail(this.link.url, key, token);
      box.empty();
      if (src) box.createEl("img", { attr: { src, alt: this.link.name } });
      else box.setText("No preview available.");
    } catch (e) {
      box.setText(`Couldn't load the preview (${e instanceof Error ? e.message : String(e)}).`);
    }
  }
}

const thumbCache = new Map<string, string | null>();

async function fetchThumbnail(url: string, key: string, token: string): Promise<string | null> {
  const cached = thumbCache.get(url);
  if (cached !== undefined) return cached;
  const node = figmaNodeId(url);
  const headers = { "X-Figma-Token": token };
  let src: string | null = null;
  if (node) {
    const res = await requestUrl({
      url: `https://api.figma.com/v1/images/${key}?ids=${encodeURIComponent(node)}&format=png&scale=1`,
      headers
    });
    const images = (res.json as { images?: Record<string, string | null> }).images ?? {};
    src = images[node] ?? null;
  } else {
    const res = await requestUrl({ url: `https://api.figma.com/v1/files/${key}?depth=1`, headers });
    src = (res.json as { thumbnailUrl?: string }).thumbnailUrl ?? null;
  }
  thumbCache.set(url, src);
  return src;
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
