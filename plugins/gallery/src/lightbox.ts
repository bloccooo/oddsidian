import { type App, type TFile, setIcon } from "obsidian";

/** Full-window image viewer: ←/→ to browse, click the image to zoom, Esc to close. */
export function openLightbox(app: App, images: TFile[], start: number) {
  if (images.length === 0) return;
  const doc = activeDocument;
  let index = Math.max(0, Math.min(start, images.length - 1));
  let zoomed = false;

  const overlay = doc.body.createDiv({ cls: "odd-lightbox" });
  overlay.tabIndex = -1;
  const stage = overlay.createDiv({ cls: "odd-lightbox-stage" });
  const img = stage.createEl("img", { cls: "odd-lightbox-img" });
  const broken = stage.createDiv({
    cls: "odd-lightbox-broken is-hidden",
    text: "This picture can't be shown. It may not be downloaded yet (click Sync), or the file may be damaged."
  });
  const bar = overlay.createDiv({ cls: "odd-lightbox-bar" });
  const caption = bar.createDiv({ cls: "odd-lightbox-caption" });
  const actions = bar.createDiv({ cls: "odd-lightbox-actions" });

  const button = (parent: HTMLElement, icon: string, label: string, cls: string, onClick: () => void) => {
    const b = parent.createEl("button", { cls: `clickable-icon ${cls}`, attr: { "aria-label": label } });
    setIcon(b, icon);
    b.onclick = (e) => {
      e.stopPropagation();
      onClick();
    };
    return b;
  };
  const prev = button(overlay, "chevron-left", "Previous (←)", "odd-lightbox-prev", () => go(-1));
  const next = button(overlay, "chevron-right", "Next (→)", "odd-lightbox-next", () => go(1));
  button(actions, "file-image", "Open the image file", "", () => {
    const file = images[index];
    close();
    if (file) void app.workspace.getLeaf("tab").openFile(file);
  });
  button(actions, "x", "Close (Esc)", "", () => close());

  const show = () => {
    const file = images[index]!;
    zoomed = false;
    stage.removeClass("is-zoomed");
    img.removeClass("is-hidden");
    broken.addClass("is-hidden");
    img.src = app.vault.getResourcePath(file);
    img.alt = file.name;
    caption.empty();
    caption.createSpan({ cls: "odd-lightbox-name", text: file.path });
    caption.createSpan({ cls: "odd-lightbox-count", text: `${index + 1} / ${images.length}` });
    img.onload = () => {
      caption.querySelector(".odd-lightbox-size")?.remove();
      caption.createSpan({ cls: "odd-lightbox-size", text: `${img.naturalWidth} × ${img.naturalHeight}` });
    };
    img.onerror = () => {
      img.addClass("is-hidden");
      broken.removeClass("is-hidden");
    };
    prev.toggleClass("is-hidden", images.length < 2);
    next.toggleClass("is-hidden", images.length < 2);
  };
  const go = (delta: number) => {
    index = (index + delta + images.length) % images.length;
    show();
  };
  const close = () => {
    doc.removeEventListener("keydown", onKey, true);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") go(-1);
    else if (e.key === "ArrowRight") go(1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  img.onclick = (e) => {
    e.stopPropagation();
    zoomed = !zoomed;
    stage.toggleClass("is-zoomed", zoomed);
  };
  stage.onclick = () => close();
  doc.addEventListener("keydown", onKey, true);
  show();
  overlay.focus();
}
