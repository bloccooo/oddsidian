import { MarkdownView, type MarkdownPostProcessorContext, Notice, TFile } from "obsidian";
import type ImagesPlugin from "../main";
import { findImageLinks, type ImageLink, linkAt, withWidth } from "./links";

/** The bit of CodeMirror's EditorView we use (Obsidian's `editor.cm`, not in the public types). */
interface CodeMirrorLike {
  posAtDOM(node: Node): number;
  state: { doc: { lineAt(pos: number): { from: number; text: string } } };
}

const MIN_WIDTH = 32;

/**
 * Drag the corner of a picture in a note (live preview or reading view) to resize it. On
 * release the width goes into the link (`![[a.png|400]]`, `![alt|400](a.png)`), which Obsidian
 * already understands. Width only, so the picture keeps its shape.
 */
export class DragResize {
  private handle: HTMLElement | null = null;
  private label: HTMLElement | null = null;
  private current: HTMLImageElement | null = null;
  private dragging = false;
  /** Reading view: each rendered section → its context (gives the section's source lines). */
  private sections = new WeakMap<HTMLElement, MarkdownPostProcessorContext>();

  constructor(private readonly plugin: ImagesPlugin) {}

  load() {
    const { plugin } = this;
    plugin.registerMarkdownPostProcessor((el, ctx) => void this.sections.set(el, ctx));

    const handle = document.body.createDiv({ cls: "odd-img-handle", attr: { "aria-label": "Drag to resize" } });
    this.label = handle.createDiv({ cls: "odd-img-handle-label" });
    this.handle = handle;
    plugin.register(() => handle.remove());

    plugin.registerDomEvent(document, "mouseover", (e) => this.onHover(e.target));
    plugin.registerDomEvent(document, "scroll", () => !this.dragging && this.hide(), true);
    plugin.registerDomEvent(window, "resize", () => !this.dragging && this.hide());
    plugin.registerDomEvent(handle, "pointerdown", (e) => this.startDrag(e));
  }

  private onHover(target: EventTarget | null) {
    if (this.dragging || target === this.handle || this.handle?.contains(target as Node)) return;
    if (this.plugin.settings.dragResize && target instanceof HTMLImageElement && this.resizable(target)) {
      this.current = target;
      this.place();
    } else if (target !== this.current) {
      this.hide();
    }
  }

  /** Only pictures written in this note (not in embedded notes, popovers, galleries, tables). */
  private resizable(img: HTMLImageElement): boolean {
    if (!img.closest(".markdown-source-view.is-live-preview .cm-content, .markdown-reading-view")) return false;
    if (img.closest(".markdown-embed, .hover-popover, .cm-table-widget, [class*='odd-gallery']")) return false;
    if (img.getBoundingClientRect().width < MIN_WIDTH) return false;
    return !!this.viewOf(img);
  }

  private viewOf(el: HTMLElement): MarkdownView | null {
    let found: MarkdownView | null = null;
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      if (!found && leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(el)) found = leaf.view;
    });
    return found;
  }

  private place(width?: number) {
    const { handle, current } = this;
    if (!handle || !current) return;
    const r = current.getBoundingClientRect();
    handle.style.left = `${r.right - 7}px`;
    handle.style.top = `${r.bottom - 7}px`;
    handle.addClass("is-visible");
    handle.toggleClass("is-dragging", width !== undefined);
    if (this.label) this.label.setText(width !== undefined ? `${Math.round(width)} px` : "");
  }

  private hide() {
    this.current = null;
    this.handle?.removeClass("is-visible", "is-dragging");
  }

  private startDrag(e: PointerEvent) {
    const img = this.current;
    const handle = this.handle;
    if (!img || !handle || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    handle.setPointerCapture(e.pointerId);
    this.dragging = true;

    const startX = e.clientX;
    const startWidth = img.getBoundingClientRect().width;
    const box = img.closest(".cm-content, .markdown-preview-sizer") ?? img.parentElement;
    const maxWidth = Math.max(startWidth, box?.getBoundingClientRect().width ?? startWidth);
    let width = startWidth;

    const move = (ev: PointerEvent) => {
      width = Math.min(maxWidth, Math.max(MIN_WIDTH, startWidth + ev.clientX - startX));
      img.style.width = `${width}px`;
      img.style.height = "auto";
      this.place(width);
    };
    const end = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      handle.releasePointerCapture(ev.pointerId);
      this.dragging = false;
      this.hide();
      if (ev.type === "pointercancel" || Math.abs(width - startWidth) < 2) this.reset(img);
      else void this.commit(img, Math.round(width));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  private reset(img: HTMLImageElement) {
    img.style.removeProperty("width");
    img.style.removeProperty("height");
  }

  private async commit(img: HTMLImageElement, width: number) {
    const view = this.viewOf(img);
    let ok = false;
    try {
      if (view?.getMode() === "source") ok = this.commitLivePreview(view, img, width);
      else if (view) ok = await this.commitReading(img, width);
    } catch (e) {
      console.error("[odd-images] resize failed", e);
    }
    if (!ok) {
      this.reset(img);
      new Notice("Couldn't find this picture's link in the note, so its size wasn't saved.");
    }
    // Obsidian re-renders the picture from the new link; drop our temporary size if it didn't.
    window.setTimeout(() => img.isConnected && this.reset(img), 1500);
  }

  /** Live preview: edit through the editor, so ⌘Z undoes it. */
  private commitLivePreview(view: MarkdownView, img: HTMLImageElement, width: number): boolean {
    const editor = view.editor;
    const cm = (editor as unknown as { cm?: CodeMirrorLike }).cm;
    if (!cm) return false;
    const pos = cm.posAtDOM(img.closest(".internal-embed") ?? img);
    const line = cm.state.doc.lineAt(pos);
    const link = linkAt(byHint(findImageLinks(line.text), img), pos - line.from);
    if (!link) return false;
    editor.replaceRange(
      withWidth(link.text, width),
      editor.offsetToPos(line.from + link.from),
      editor.offsetToPos(line.from + link.to)
    );
    return true;
  }

  /** Reading view: find the section's lines, then the n-th picture link in them. */
  private async commitReading(img: HTMLImageElement, width: number): Promise<boolean> {
    let section: HTMLElement | null = img;
    while (section && !this.sections.has(section)) section = section.parentElement;
    const ctx = section ? this.sections.get(section) : undefined;
    const info = section && ctx?.getSectionInfo(section);
    const file = ctx && this.plugin.app.vault.getAbstractFileByPath(ctx.sourcePath);
    if (!section || !info || !(file instanceof TFile)) return false;

    const imgs = Array.from(section.querySelectorAll("img")).filter((i) => !i.closest(".markdown-embed"));
    const index = imgs.indexOf(img);
    let ok = false;
    await this.plugin.app.vault.process(file, (data) => {
      const lines = data.split("\n");
      const start = lines.slice(0, info.lineStart).reduce((n, l) => n + l.length + 1, 0);
      const text = lines.slice(info.lineStart, info.lineEnd + 1).join("\n");
      const links = findImageLinks(text);
      const hinted = byHint(links, img);
      const link =
        links[index] && hinted.includes(links[index]) ? links[index] : hinted.length === 1 ? hinted[0] : null;
      if (!link) return data;
      ok = true;
      return data.slice(0, start + link.from) + withWidth(link.text, width) + data.slice(start + link.to);
    });
    return ok;
  }
}

/** Links that mention the picture's file name (all of them if none or no name is known). */
function byHint(links: ImageLink[], img: HTMLImageElement): ImageLink[] {
  const name = fileNameOf(img);
  if (!name) return links;
  const matching = links.filter((l) => {
    try {
      return decodeURIComponent(l.text).includes(name);
    } catch {
      return l.text.includes(name);
    }
  });
  return matching.length ? matching : links;
}

function fileNameOf(img: HTMLImageElement): string | null {
  const embedSrc = img.closest(".internal-embed")?.getAttribute("src");
  const raw = embedSrc ? embedSrc.split("|")[0]!.split("#")[0]! : (img.getAttribute("src") ?? "").split("?")[0]!;
  const name = raw.slice(raw.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name) || null;
  } catch {
    return name || null;
  }
}
