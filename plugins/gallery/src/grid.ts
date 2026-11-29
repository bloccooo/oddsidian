import { type App, type TFile } from "obsidian";
import { openLightbox } from "./lightbox";

/** Renders thumbnails; clicking one opens the lightbox on it. Images load lazily while scrolling. */
export function renderImageGrid(app: App, parent: HTMLElement, images: TFile[], size: number) {
  const grid = parent.createDiv({ cls: "odd-gallery-grid" });
  grid.style.setProperty("--odd-gallery-size", `${size}px`);
  images.forEach((file, i) => {
    const tile = grid.createDiv({ cls: "odd-gallery-tile", attr: { "aria-label": file.name } });
    tile.createEl("img", {
      attr: { src: app.vault.getResourcePath(file), alt: file.name, loading: "lazy", decoding: "async" }
    });
    tile.onclick = () => openLightbox(app, images, i);
  });
  return grid;
}
