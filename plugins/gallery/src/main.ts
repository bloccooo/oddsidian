import {
  type App,
  MarkdownRenderChild,
  Plugin,
  PluginSettingTab,
  Setting,
  TFile,
  TFolder,
  debounce,
  type TAbstractFile
} from "obsidian";
import { loadLocal, settingsHowItWorks, settingsIntro, toggleSetting } from "@oddsidian/shared/obsidian";
import { renderImageGrid } from "./grid";
import { candidatePaths, isImagePath, looksLikeImageFolder, naturalCompare, parseGalleryBlock } from "./images";
import { GALLERY_VIEW_TYPE, GalleryView } from "./view";

interface GallerySettings {
  /** Clicking a folder that's mostly images also opens it as a gallery. */
  openOnFolderClick: boolean;
}

const DEFAULT_SETTINGS: GallerySettings = { openOnFolderClick: true };
const THUMB_KEY = "odd-gallery:thumbSize";

export default class GalleryPlugin extends Plugin {
  override settings: GallerySettings = DEFAULT_SETTINGS;

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<GallerySettings> | null) };
    this.addSettingTab(new GallerySettingTab(this.app, this));
    this.registerView(GALLERY_VIEW_TYPE, (leaf) => new GalleryView(leaf, this));

    this.addCommand({
      id: "open-folder",
      name: "Open this folder as a gallery",
      callback: () => void this.openGallery(this.app.workspace.getActiveFile()?.parent ?? this.app.vault.getRoot())
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file: TAbstractFile) => {
        if (!(file instanceof TFolder)) return;
        menu.addItem((item) =>
          item
            .setTitle("Open as gallery")
            .setIcon("images")
            .setSection("open")
            .onClick(() => void this.openGallery(file))
        );
      })
    );

    // Clicking an image folder in the file explorer (it still expands as usual).
    // `.nav-folder-title[data-path]` isn't public API; if it changes, this silently stops.
    this.registerDomEvent(document, "click", (e) => {
      if (!this.settings.openOnFolderClick || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const title = (e.target as HTMLElement | null)?.closest?.(".nav-folder-title[data-path]");
      if (!title) return;
      const folder = this.app.vault.getAbstractFileByPath(title.getAttribute("data-path") ?? "");
      if (folder instanceof TFolder && looksLikeImageFolder(folder.children.map((c) => c.name))) {
        void this.openGallery(folder, false);
      }
    });

    this.registerMarkdownCodeBlockProcessor("gallery", (source, el, ctx) => {
      const child = new GalleryBlockChild(el, this, source, ctx.sourcePath);
      ctx.addChild(child);
    });
  }

  async persistSettings() {
    await this.saveData(this.settings);
  }

  thumbSize(): number {
    const n = Number(loadLocal(this.app, THUMB_KEY, 180));
    return Number.isFinite(n) ? n : 180;
  }

  setThumbSize(n: number) {
    this.app.saveLocalStorage(THUMB_KEY, n);
  }

  /**
   * Shows the folder as a gallery in the current tab, like opening a file: it becomes the
   * active page (so the file list stops highlighting the previous note, and clicking that
   * note brings it back), and the back button returns to it.
   */
  async openGallery(folder: TFolder, focus = true) {
    const leaf = this.app.workspace.getLeaf(false);
    const prev =
      leaf.view.getViewType() === GALLERY_VIEW_TYPE
        ? (leaf.view.getState() as { folder?: string; recursive?: boolean })
        : {};
    if (prev.folder === folder.path) {
      this.app.workspace.setActiveLeaf(leaf, { focus });
      return;
    }
    await leaf.setViewState(
      { type: GALLERY_VIEW_TYPE, active: true, state: { folder: folder.path, recursive: prev.recursive ?? false } },
      { history: true }
    );
    // Clicked in the file list: keep the keyboard there (arrow keys keep working).
    this.app.workspace.setActiveLeaf(leaf, { focus });
  }
}

/** A ```gallery code block: renders, and re-renders when images in its folders change. */
class GalleryBlockChild extends MarkdownRenderChild {
  constructor(
    el: HTMLElement,
    private readonly plugin: GalleryPlugin,
    private readonly source: string,
    private readonly notePath: string
  ) {
    super(el);
  }

  override onload() {
    this.render();
    const rerender = debounce(() => this.render(), 500, true);
    const onChange = (f: TAbstractFile) => {
      if (isImagePath(f.path)) rerender();
    };
    this.registerEvent(this.plugin.app.vault.on("create", onChange));
    this.registerEvent(this.plugin.app.vault.on("delete", onChange));
    this.registerEvent(this.plugin.app.vault.on("rename", onChange));
  }

  private render() {
    const app = this.plugin.app;
    const el = this.containerEl;
    el.empty();
    el.addClass("odd-gallery-block");
    const block = parseGalleryBlock(this.source);
    const noteFolder = app.vault.getAbstractFileByPath(this.notePath)?.parent?.path ?? "";
    const images: TFile[] = [];
    const missing: string[] = [];
    for (const src of block.sources) {
      const found = resolve(app, src, noteFolder);
      if (!found) missing.push(src);
      else if (found instanceof TFile) images.push(found);
      else images.push(...folderImages(found, block.recursive));
    }
    if (block.sources.length === 0) {
      el.createDiv({
        cls: "odd-gallery-empty",
        text: "Write a folder path inside the gallery block, e.g. Art/Concepts"
      });
    }
    for (const m of missing) el.createDiv({ cls: "odd-gallery-missing", text: `Not found: ${m}` });
    const unique = [...new Set(images)];
    if (unique.length) renderImageGrid(app, el, unique, block.size ?? 140);
    else if (block.sources.length && !missing.length)
      el.createDiv({ cls: "odd-gallery-empty", text: "No images here yet." });
  }
}

function resolve(app: App, source: string, noteFolder: string): TFile | TFolder | null {
  for (const p of candidatePaths(source, noteFolder)) {
    const f = app.vault.getAbstractFileByPath(p === "" ? "/" : p);
    if (f instanceof TFolder || (f instanceof TFile && isImagePath(f.path))) return f;
  }
  // `![[name.png]]`-style: find the image by name anywhere.
  const linked = app.metadataCache.getFirstLinkpathDest(source, noteFolder);
  return linked && isImagePath(linked.path) ? linked : null;
}

function folderImages(folder: TFolder, recursive: boolean): TFile[] {
  const out: TFile[] = [];
  for (const child of folder.children) {
    if (child instanceof TFile && isImagePath(child.path)) out.push(child);
    else if (recursive && child instanceof TFolder) out.push(...folderImages(child, true));
  }
  return out.sort((a, b) => naturalCompare(a.path, b.path));
}

class GallerySettingTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: GalleryPlugin
  ) {
    super(app, plugin);
  }

  override display() {
    const el = this.containerEl;
    el.empty();
    settingsIntro(
      el,
      "Odd Gallery",
      "Shows folders of pictures as a gallery, and puts a grid of pictures inside a note."
    );

    toggleSetting(
      el,
      "Open picture folders as a gallery",
      "Clicking a folder that's mostly pictures in the file list shows it as a gallery. Shared with the team.",
      this.plugin.settings.openOnFolderClick,
      async (v) => {
        this.plugin.settings.openOnFolderClick = v;
        await this.plugin.persistSettings();
      }
    );

    settingsHowItWorks(el, [
      [
        "Open a folder as a gallery",
        "Click a folder that's mostly pictures in the file list (or right-click any folder → Open as gallery). " +
          "Back (←) returns to where you were."
      ],
      [
        "Look at a picture",
        "Click a picture to see it big. ← → browse, click again to zoom to 100%, Esc closes. The slider changes " +
          "the size of the thumbnails; Include subfolders adds the pictures of subfolders."
      ],
      [
        "Pictures inside a note",
        createFragment((f) => {
          f.appendText("Add a gallery block: one folder or picture per line; size and subfolders are optional.");
          f.createEl("pre", {
            cls: "odd-gallery-usage",
            text: "```gallery\nArt/Concepts\nsize: 160\nsubfolders: yes\n```"
          });
        })
      ]
    ]);
  }
}
