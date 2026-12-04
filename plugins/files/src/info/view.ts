import { ItemView, Notice, TFile, type WorkspaceLeaf, setIcon } from "obsidian";
import { openWithDefaultApp, showInFolder } from "@oddsidian/shared/obsidian";
import { countWords, fileKind, formatBytes, formatDuration, kindLabel } from "./format";
import type { AssetMeasurer } from "./measure";

export const INFO_VIEW_TYPE = "odd-file-info";

/** Sidebar tab describing the active file. */
export class FileInfoView extends ItemView {
  private file: TFile | null = null;
  /** Bumped on every render, so slow metadata (video length) never lands on the wrong file. */
  private generation = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly measurer: AssetMeasurer
  ) {
    super(leaf);
  }

  override getViewType() {
    return INFO_VIEW_TYPE;
  }

  override getIcon() {
    return "info";
  }

  override getDisplayText() {
    return "File info";
  }

  override async onOpen() {
    this.contentEl.addClass("odd-file-info");
    this.registerEvent(this.app.workspace.on("file-open", (f) => f && this.show(f)));
    this.registerEvent(
      this.app.vault.on("modify", (f) => {
        if (f instanceof TFile && f === this.file) this.show(f);
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (f) => {
        if (f instanceof TFile && f === this.file) this.show(f);
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (f) => {
        if (f === this.file) this.show(null);
      })
    );
    this.register(
      this.measurer.onModelCounted((path) => {
        if (this.file?.path === path) this.show(this.file);
      })
    );
    this.show(this.app.workspace.getActiveFile());
  }

  show(file: TFile | null) {
    this.file = file;
    const gen = ++this.generation;
    const el = this.contentEl;
    el.empty();
    if (!file) {
      el.createDiv({ cls: "odd-file-info-empty", text: "Open a file to see its details." });
      return;
    }
    const kind = fileKind(file.extension);
    const head = el.createDiv({ cls: "odd-file-info-head" });
    setIcon(head.createDiv({ cls: "odd-file-info-icon" }), ICONS[kind]);
    head.createDiv({ cls: "odd-file-info-name", text: file.name });

    const table = el.createDiv({ cls: "odd-file-info-rows" });
    const row = (label: string, value: string) => {
      const r = table.createDiv({ cls: "odd-file-info-row" });
      r.createDiv({ cls: "odd-file-info-label", text: label });
      return r.createDiv({ cls: "odd-file-info-value", text: value });
    };
    row("Type", kindLabel(kind, file.extension));
    row("Size", formatBytes(file.stat.size));
    row("Folder", file.parent?.path === "/" || !file.parent ? "(vault root)" : file.parent.path);
    row("Modified", formatDate(file.stat.mtime));
    row("Created", formatDate(file.stat.ctime));

    const later = (label: string) => row(label, "…");
    if (kind === "image" || kind === "video" || kind === "audio") {
      const size = kind === "audio" ? null : later(kind === "image" ? "Dimensions" : "Resolution");
      const length = kind === "image" ? null : later("Length");
      void this.measurer.measure(file).then((m) => {
        if (gen !== this.generation) return;
        size?.setText(m.width && m.height ? `${m.width} × ${m.height} px` : "–");
        length?.setText(m.duration !== undefined ? formatDuration(m.duration) : "Can't be played here");
      });
    } else if (kind === "model") {
      const counts = this.measurer.modelCounts(file);
      const open = "Open the model to count";
      row("Vertices", counts ? counts.vertices.toLocaleString() : open);
      row("Triangles", counts ? counts.triangles.toLocaleString() : open);
    } else if (kind === "note") {
      const words = later("Words");
      void this.app.vault.cachedRead(file).then((text) => {
        if (gen === this.generation) words.setText(countWords(text).toLocaleString());
      });
      const cache = this.app.metadataCache.getFileCache(file);
      const links = (cache?.links?.length ?? 0) + (cache?.embeds?.length ?? 0);
      row("Links", String(links));
      const backlinks = Object.values(this.app.metadataCache.resolvedLinks).filter((l) => l[file.path]).length;
      row("Linked from", backlinks === 1 ? "1 note" : `${backlinks} notes`);
    }

    const actions = el.createDiv({ cls: "odd-file-info-actions" });
    const button = (icon: string, text: string, onClick: () => void) => {
      const b = actions.createEl("button", { cls: "odd-file-info-button" });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text });
      b.onclick = onClick;
    };
    button("external-link", "Open in default app", () => openWithDefaultApp(this.app, file.path));
    button("folder-open", "Show in system folder", () => showInFolder(this.app, file.path));
    button("copy", "Copy path", () => {
      navigator.clipboard.writeText(file.path).then(
        () => new Notice("Path copied."),
        (e) => {
          console.error("[odd-files] copy failed", e);
          new Notice("Couldn't copy the path.");
        }
      );
    });
  }
}

const ICONS: Record<ReturnType<typeof fileKind>, string> = {
  note: "file-text",
  canvas: "layout-dashboard",
  image: "file-image",
  video: "file-video",
  audio: "file-audio",
  model: "box",
  pdf: "file-text",
  spreadsheet: "sheet",
  other: "file"
};

function formatDate(ms: number): string {
  if (!ms) return "–";
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
