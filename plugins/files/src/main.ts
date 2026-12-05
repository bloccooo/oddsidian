import { isAsset } from "@oddsidian/shared";
import { loadSettings } from "@oddsidian/shared/obsidian";
import { FileView, Notice, Plugin, TFolder, type TAbstractFile, type ViewCreator, normalizePath } from "obsidian";
import type { NewFileKind } from "@oddsidian/shared/obsidian";
import { CODE_VIEW_TYPE, CodeView } from "./code/view";
import { RESERVED_EXTENSIONS } from "./code/languages";
import { nameFromFigmaUrl, safeFileName, serializeFigmaFile } from "./figma/file";
import { FIGMA_VIEW_TYPE, FigmaLinkModal, FigmaView } from "./figma/view";
import { HTML_VIEW_TYPE, HtmlView } from "./html/view";
import { Backdrops } from "./backdrop";
import { registerPreviews } from "./embed/previews";
import { MODEL_EXTENSIONS } from "./model/formats";
import { MODEL_VIEW_TYPE, ModelView } from "./model/view";
import { SHEET_EXTENSIONS, SHEET_VIEW_TYPE, SheetView } from "./sheet/view";
import { type ViewRegistryLike, takeOverExtension } from "./svg/takeover";
import { SVG_VIEW_TYPE, SvgView } from "./svg/view";
import { FileInfoView, INFO_VIEW_TYPE } from "./info/view";
import { InfoSidebar } from "./info/sidebar";
import { AssetMeasurer } from "./info/measure";
import { AssetStatusBar } from "./info/status";
import { DEFAULT_SETTINGS, type OddFilesSettings, OddFilesSettingTab } from "./settings";

export default class OddFilesPlugin extends Plugin {
  override settings: OddFilesSettings = DEFAULT_SETTINGS;
  readonly backdrops = new Backdrops(this.app);
  private readonly info = new InfoSidebar(this.app);
  private readonly measurer = new AssetMeasurer(this.app);
  private hasInfoTab = false;

  override async onload() {
    this.settings = await loadSettings<OddFilesSettings>(this, DEFAULT_SETTINGS);
    this.addSettingTab(new OddFilesSettingTab(this.app, this));

    // View types are the ones the old plugins (odd-file-views, odd-file-info, odd-xlsx) used, so
    // open tabs and Odd Explorer's rules keep working. While an old plugin is still on, it keeps
    // its views: each `view()` below steps aside instead of failing.
    if (this.view(CODE_VIEW_TYPE, (leaf) => new CodeView(leaf, this))) {
      this.claim(
        this.settings.codeExtensions.filter((e) => !RESERVED_EXTENSIONS.has(e)),
        CODE_VIEW_TYPE
      );
    }
    if (this.view(HTML_VIEW_TYPE, (leaf) => new HtmlView(leaf))) this.claim(["html", "htm"], HTML_VIEW_TYPE);
    if (this.view(FIGMA_VIEW_TYPE, (leaf) => new FigmaView(leaf))) this.claim(["figma"], FIGMA_VIEW_TYPE);
    if (this.view(SHEET_VIEW_TYPE, (leaf) => new SheetView(leaf))) this.claim(SHEET_EXTENSIONS, SHEET_VIEW_TYPE);

    // .svg belongs to Obsidian's image view: take it over (private registry, guarded) and give it
    // back when this plugin is turned off. If that fails, SVGs open in Obsidian's image view.
    if (this.view(SVG_VIEW_TYPE, (leaf) => new SvgView(leaf, this.backdrops))) {
      const giveBackSvg = takeOverExtension(this.viewRegistry(), "svg", "image", SVG_VIEW_TYPE);
      if (giveBackSvg) this.register(giveBackSvg);
      else console.warn("[odd-files] Couldn't take over .svg files; they open in Obsidian's image view.");
    }

    if (this.view(MODEL_VIEW_TYPE, (leaf) => new ModelView(leaf, this.backdrops, this.measurer))) {
      this.claim(MODEL_EXTENSIONS, MODEL_VIEW_TYPE);
    }
    // Background button on pictures (ours and Obsidian's own) and 3D models.
    this.backdrops.watchImageViews((unhook) => this.register(unhook));

    // File info tab in the right sidebar: opens only when asked (its tab, the command).
    // No key of its own: Odd Keys recommends ⌘I, shared with italic (see fileInfoAvailable).
    if (this.view(INFO_VIEW_TYPE, (leaf) => new FileInfoView(leaf, this.measurer))) {
      this.hasInfoTab = true;
      this.addCommand({
        id: "show-file-info",
        name: "Show file info",
        checkCallback: (checking) => {
          if (!this.fileInfoAvailable()) return false;
          if (!checking) void this.info.reveal();
          return true;
        }
      });
      this.app.workspace.onLayoutReady(() => void this.info.ensureLeaf());
    }
    // Size, length or vertices of the open picture, video, audio or 3D model, in the status bar.
    new AssetStatusBar(this, this.measurer).load();

    // Previews of our file types on canvas cards, in link hover popups and in ![[x]] embeds.
    const unregisterPreviews = registerPreviews(this.app, this.settings.codeExtensions);
    if (unregisterPreviews) this.register(unregisterPreviews);
    else console.warn("[odd-files] Couldn't add file previews; canvas cards and hovers show the file name only.");

    this.addCommand({
      id: "new-figma-link",
      name: "New Figma link",
      callback: () => this.newFigmaLink(this.app.workspace.getActiveFile()?.parent ?? null)
    });
  }

  /**
   * Odd Manager rebuilt the tabs restored before the team plugins were on (LEAVES_REVIVED). The
   * File info tab may have been a ghost when this plugin checked for it at start and got made a
   * second time: close the extra one now that both are real.
   */
  oddLeavesRevived() {
    if (this.hasInfoTab) void this.info.ensureLeaf();
  }

  /**
   * "Show file info" works on an open asset (picture, video, audio, 3D model) when you're not
   * typing. ⌘I is shared with italic: when this says no, Obsidian runs the next command on the
   * key (italic). The command palette's own search box doesn't count as typing.
   */
  private fileInfoAvailable(): boolean {
    const file = this.app.workspace.getActiveViewOfType(FileView)?.file;
    if (!file || !isAsset(file.extension)) return false;
    const focused = activeDocument.activeElement;
    const typing = focused?.closest?.("input, textarea, [contenteditable='true']");
    return !typing || !!focused?.closest(".modal-container");
  }

  /** Registers a view type unless another plugin (an old Odd plugin still on) already has it. */
  private view(type: string, create: ViewCreator): boolean {
    if (this.hasViewType(type)) {
      console.warn(`[odd-files] "${type}" is still handled by an old plugin; turn it off in Odd Manager.`);
      return false;
    }
    this.registerView(type, create);
    return true;
  }

  /** Registers extensions one by one: another plugin owning one mustn't break the rest. */
  private claim(extensions: string[], viewType: string) {
    for (const ext of extensions) {
      try {
        this.registerExtensions([ext], viewType);
      } catch {
        console.warn(`[odd-files] .${ext} is already handled by another plugin; skipping.`);
      }
    }
  }

  async persistSettings() {
    await this.saveData(this.settings);
  }

  /** Obsidian's private view registry (guarded: may be missing in a future version). */
  private viewRegistry(): (ViewRegistryLike & { viewByType?: Record<string, unknown> }) | null {
    return (
      (this.app as unknown as { viewRegistry?: ViewRegistryLike & { viewByType?: Record<string, unknown> } })
        .viewRegistry ?? null
    );
  }

  /** Is a view type registered (by us or another plugin)? */
  private hasViewType(type: string): boolean {
    return !!this.viewRegistry()?.viewByType?.[type];
  }

  /** Entries for Odd Explorer's "New…" menu (see NewFileKind). */
  newFileKinds(): NewFileKind[] {
    return [{ title: "Figma link", icon: "figma", create: (folder) => this.newFigmaLink(folder) }];
  }

  refreshCodeViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(CODE_VIEW_TYPE)) {
      if (leaf.view instanceof CodeView) leaf.view.refreshSettings();
    }
  }

  private newFigmaLink(folder: TFolder | null) {
    const parent = folder ?? this.app.vault.getRoot();
    new FigmaLinkModal(
      this.app,
      "New Figma link",
      { name: "", url: "" },
      async (link) => {
        const name = safeFileName(link.name || nameFromFigmaUrl(link.url));
        let path = normalizePath(`${parent.path}/${name}.figma`);
        for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) {
          path = normalizePath(`${parent.path}/${name} ${i}.figma`);
        }
        try {
          const file = await this.app.vault.create(path, serializeFigmaFile({ ...link, name: link.name || name }));
          await this.app.workspace.getLeaf(false).openFile(file);
        } catch (e) {
          console.error("[odd-files] couldn't create the Figma link", e);
          new Notice("Couldn't create the link. Try again.");
        }
      },
      nameFromFigmaUrl
    ).open();
  }
}
