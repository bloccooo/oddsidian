import { MarkdownView, Notice, TFile, debounce, setIcon } from "obsidian";
import { isFileListMenu } from "@oddsidian/shared/obsidian";
import type ExplorerPlugin from "../main";
import { pickEmoji } from "./picker";
import { buildIconCss, normalizeIcon } from "./value";

/** MarkdownView's inline title element: not in the public typings, but long-standing. */
interface WithInlineTitle {
  inlineTitleEl?: HTMLElement;
}

/**
 * Emoji page icons stored in the `icon:` frontmatter property (renaming the file would
 * rewrite links and churn git). Shown above the page title (click to change) and before
 * the page name in the file list.
 */
export class PageIcons {
  private style!: HTMLStyleElement;
  private lastCss = "";
  private buttons = new Set<HTMLElement>();
  private readonly refreshExplorer = debounce(() => this.renderExplorer(), 300, true);
  private readonly refreshTitles = debounce(() => this.renderTitles(), 50, true);

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.style = document.head.createEl("style", { attr: { id: "odd-explorer-icons" } });

    this.plugin.addCommand({
      id: "set-icon",
      name: "Set note icon",
      checkCallback: (checking) => {
        const file = app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.choose(file);
        return true;
      }
    });
    this.plugin.registerEvent(
      app.workspace.on("file-menu", (menu, file, source) => {
        if (!(file instanceof TFile) || file.extension !== "md" || isFileListMenu(source)) return;
        menu.addItem((item) =>
          item
            .setTitle(this.iconOf(file) ? "Change icon" : "Add icon")
            .setIcon("smile-plus")
            .setSection("action")
            .onClick(() => void this.choose(file))
        );
      })
    );

    this.plugin.registerEvent(
      app.metadataCache.on("changed", () => {
        this.refreshExplorer();
        this.refreshTitles();
      })
    );
    this.plugin.registerEvent(app.metadataCache.on("resolved", () => this.refreshExplorer()));
    this.plugin.registerEvent(app.vault.on("rename", () => this.refreshExplorer()));
    this.plugin.registerEvent(app.vault.on("delete", () => this.refreshExplorer()));
    this.plugin.registerEvent(app.workspace.on("layout-change", () => this.refreshTitles()));
    this.plugin.registerEvent(app.workspace.on("file-open", () => this.refreshTitles()));
    app.workspace.onLayoutReady(() => {
      this.renderExplorer();
      this.renderTitles();
    });
  }

  unload() {
    this.style?.remove();
    for (const b of this.buttons) b.remove();
    this.buttons.clear();
  }

  iconOf(file: TFile): string | null {
    return normalizeIcon(this.plugin.app.metadataCache.getFileCache(file)?.frontmatter?.icon);
  }

  async choose(file: TFile) {
    const picked = await pickEmoji(this.plugin.app, this.iconOf(file));
    if (picked === null) return;
    try {
      await this.plugin.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
        if (picked) fm.icon = picked;
        else delete fm.icon;
      });
    } catch (e) {
      console.error(`[odd-explorer] couldn't save the icon of ${file.path}`, e);
      new Notice(
        "Couldn't save the icon. If the properties at the top of this note look broken, fix them, then try again."
      );
    }
  }

  private renderExplorer() {
    const icons = new Map<string, string>();
    for (const file of this.plugin.app.vault.getMarkdownFiles()) {
      const icon = this.iconOf(file);
      if (icon) icons.set(file.path, icon);
    }
    const css = buildIconCss(icons);
    if (css !== this.lastCss) {
      this.lastCss = css;
      this.style.textContent = css;
    }
  }

  /** Keeps one icon button right before each open note's inline title. */
  private renderTitles() {
    const seen = new Set<HTMLElement>();
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.file) continue;
      const title = (view as unknown as WithInlineTitle).inlineTitleEl;
      if (!title?.parentElement) continue;
      let button = view.containerEl.querySelector<HTMLElement>(".odd-page-icon");
      if (!button) {
        button = createDiv({ cls: "odd-page-icon" });
        this.buttons.add(button);
      }
      if (button.nextElementSibling !== title) title.parentElement.insertBefore(button, title);
      seen.add(button);
      const file = view.file;
      const icon = this.iconOf(file);
      if (button.dataset.icon !== (icon ?? "") || button.dataset.path !== file.path) {
        button.dataset.icon = icon ?? "";
        button.dataset.path = file.path;
        button.empty();
        button.toggleClass("is-empty", !icon);
        if (icon) {
          button.createSpan({ cls: "odd-page-icon-emoji", text: icon });
          button.setAttribute("aria-label", "Change icon");
        } else {
          const add = button.createSpan({ cls: "odd-page-icon-add" });
          setIcon(add.createSpan(), "smile-plus");
          add.createSpan({ text: "Add icon" });
          button.removeAttribute("aria-label");
        }
      }
      button.onclick = () => void this.choose(file);
    }
    for (const b of this.buttons) {
      if (!seen.has(b)) {
        b.remove();
        this.buttons.delete(b);
      }
    }
  }
}
