import { type App, type TFile } from "obsidian";
import { openLightbox } from "./lightbox";

/** Thumbnails drawn at first; "Show more" adds the next batch (big folders stay light). */
export const GRID_BATCH = 300;

/**
 * Renders thumbnails; clicking one opens the lightbox on it (browsing covers every picture, shown
 * or not). Images load lazily while scrolling; a picture that can't load shows its name instead.
 */
export function renderImageGrid(app: App, parent: HTMLElement, images: TFile[], size: number, shown = GRID_BATCH) {
  const grid = parent.createDiv({ cls: "odd-gallery-grid" });
  grid.style.setProperty("--odd-gallery-size", `${size}px`);
  let drawn = 0;
  let more: HTMLElement | null = null;
  const draw = (count: number) => {
    const end = Math.min(images.length, drawn + count);
    for (; drawn < end; drawn++) tile(app, grid, images, drawn);
    more?.remove();
    more = null;
    const left = images.length - drawn;
    if (left > 0) {
      more = parent.createEl("button", {
        cls: "odd-gallery-more",
        text: left === 1 ? "Show 1 more picture" : `Show ${left.toLocaleString()} more pictures`
      });
      more.onclick = () => draw(GRID_BATCH);
    }
  };
  draw(shown);
  return grid;
}

function tile(app: App, grid: HTMLElement, images: TFile[], i: number) {
  const file = images[i]!;
  const tile = grid.createDiv({ cls: "odd-gallery-tile", attr: { "aria-label": file.name } });
  const img = tile.createEl("img", {
    attr: { src: app.vault.getResourcePath(file), alt: file.name, loading: "lazy", decoding: "async" }
  });
  img.onerror = () => {
    img.remove();
    tile.addClass("is-broken");
    tile.createDiv({ cls: "odd-gallery-broken-name", text: file.name });
    tile.createDiv({ cls: "odd-gallery-broken-text", text: "Can't show this picture" });
  };
  tile.onclick = () => openLightbox(app, images, i);
}
