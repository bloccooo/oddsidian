// Figma's live preview frame, shared by the .figma tab and ![[x.figma]] in notes. Offline, a
// plain message replaces it (the frame would show a browser error page or stay blank).
import { ButtonComponent } from "obsidian";

export const FIGMA_HINT =
  "Blank or asking to log in? Check your internet connection, then log in to Figma inside the preview once, " +
  "or share the file with “anyone with the link”.";

/** The preview, or the offline message with Try again (`retry` re-renders). */
export function renderFigmaFrame(parent: HTMLElement, embedUrl: string, title: string, cls: string, retry: () => void) {
  if (!navigator.onLine) {
    const box = parent.createDiv({ cls: `${cls} odd-figma-placeholder odd-figma-offline` });
    box.createDiv({ text: "You're offline: the preview needs internet. Open in Figma works once you're back." });
    new ButtonComponent(box).setButtonText("Try again").onClick(retry);
    return;
  }
  parent.createEl("iframe", { cls, attr: { src: embedUrl, allowfullscreen: "", title } });
}
