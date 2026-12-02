// Measures of asset files (picture size, video/audio length, 3D model vertices), shared by the
// status bar and the File info tab. Pictures and media are measured from their file; 3D model
// counts (File info only) come from the 3D viewer once it has loaded the model (parsing a model
// just for a count would be too heavy).
import type { App, TFile } from "obsidian";
import { type AssetMeasures, fileKind } from "./format";

/** What the 3D viewer counted in a model. */
export interface ModelCounts {
  vertices: number;
  triangles: number;
}

export class AssetMeasurer {
  /** Per path, for one version of the file (mtime): measuring again is only needed after a change. */
  private readonly cache = new Map<string, { mtime: number; measures: Promise<AssetMeasures> }>();
  private readonly models = new Map<string, { mtime: number; counts: ModelCounts }>();
  private readonly listeners = new Set<(path: string) => void>();

  constructor(private readonly app: App) {}

  /** Called on every model count reported: redraw if it's the file you show. Returns an unsubscribe. */
  onModelCounted(cb: (path: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** From the 3D viewer, once a model is shown. */
  reportModel(file: TFile, counts: ModelCounts) {
    this.models.set(file.path, { mtime: file.stat.mtime, counts });
    for (const cb of this.listeners) cb(file.path);
  }

  /** The 3D viewer's counts for this version of the model, if it has been opened. */
  modelCounts(file: TFile): ModelCounts | null {
    const m = this.models.get(file.path);
    return m && m.mtime === file.stat.mtime ? m.counts : null;
  }

  measure(file: TFile): Promise<AssetMeasures> {
    const kind = fileKind(file.extension);
    const cached = this.cache.get(file.path);
    if (cached && cached.mtime === file.stat.mtime) return cached.measures;
    const src = this.app.vault.getResourcePath(file);
    const measures =
      kind === "image" ? measureImage(src) : kind === "video" || kind === "audio" ? measureMedia(kind, src) : null;
    const result = measures ?? Promise.resolve({});
    this.cache.set(file.path, { mtime: file.stat.mtime, measures: result });
    return result;
  }
}

function measureImage(src: string): Promise<AssetMeasures> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({});
    img.src = src;
  });
}

function measureMedia(kind: "video" | "audio", src: string): Promise<AssetMeasures> {
  return new Promise((resolve) => {
    const media = document.createElement(kind);
    media.preload = "metadata";
    media.onloadedmetadata = () => {
      const out: AssetMeasures = { duration: media.duration };
      if (media instanceof HTMLVideoElement && media.videoWidth) {
        out.width = media.videoWidth;
        out.height = media.videoHeight;
      }
      media.removeAttribute("src");
      resolve(out);
    };
    media.onerror = () => resolve({});
    media.src = src;
  });
}
