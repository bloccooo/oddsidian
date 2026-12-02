// Canvas support through Obsidian's private canvas API (not in the public typings, guarded
// everywhere: if a future Obsidian changes it, canvas comments fall back to whole-file ones).
import type { TFile, View, WorkspaceLeaf } from "obsidian";

export interface CanvasNode {
  id: string;
  text?: string;
  nodeEl?: HTMLElement;
  getData?: () => { type?: string; text?: string };
  setText?: (text: string) => void;
  setData?: (data: Record<string, unknown>) => void;
}

interface Canvas {
  selection?: Set<CanvasNode>;
  nodes?: Map<string, CanvasNode>;
  requestSave?: () => void;
  selectOnly?: (node: CanvasNode) => void;
  zoomToSelection?: () => void;
  zoomToBbox?: (bbox: { minX: number; minY: number; maxX: number; maxY: number }) => void;
  /** Canvas coordinates of a mouse event. */
  posFromEvt?: (e: MouseEvent) => { x: number; y: number };
  /** The moving, zooming layer the cards are drawn in. */
  canvasEl?: HTMLElement;
  wrapperEl?: HTMLElement;
}

interface CanvasView extends View {
  file?: TFile | null;
  canvas?: Canvas;
}

export function canvasOf(view: View | null | undefined): Canvas | null {
  if (!view || view.getViewType() !== "canvas") return null;
  const canvas = (view as CanvasView).canvas;
  return canvas && canvas.nodes instanceof Map ? canvas : null;
}

/** The one selected card of a canvas, if exactly one is selected. */
export function selectedNode(view: View | null | undefined): CanvasNode | null {
  const sel = canvasOf(view)?.selection;
  if (!(sel instanceof Set) || sel.size !== 1) return null;
  const node = [...sel][0];
  return node && typeof node.id === "string" ? node : null;
}

export function nodeText(node: CanvasNode): string | null {
  const data = node.getData?.();
  if (data && data.type === "text" && typeof data.text === "string") return data.text;
  if (!data && typeof node.text === "string") return node.text;
  return null;
}

/** Changes a text card through the open canvas (so it isn't overwritten by the canvas's own save). */
export function setNodeText(view: View, node: CanvasNode, text: string): boolean {
  const canvas = canvasOf(view);
  if (!canvas) return false;
  try {
    if (typeof node.setText === "function") node.setText(text);
    else if (typeof node.setData === "function" && node.getData) node.setData({ ...node.getData(), text });
    else return false;
    canvas.requestSave?.();
    return true;
  } catch {
    return false;
  }
}

/** Open canvas leaves showing a file. */
export function canvasLeaves(leaves: WorkspaceLeaf[], path: string): WorkspaceLeaf[] {
  return leaves.filter((l) => canvasOf(l.view) && (l.view as CanvasView).file?.path === path);
}

export function focusNode(view: View, nodeId: string): boolean {
  const canvas = canvasOf(view);
  const node = canvas?.nodes?.get(nodeId);
  if (!canvas || !node) return false;
  try {
    canvas.selectOnly?.(node);
    canvas.zoomToSelection?.();
    return true;
  } catch {
    return false;
  }
}

/** Puts a 💬 badge on canvas cards that have node comments (pictures, files…). */
export function decorateCanvas(view: View, countFor: (nodeId: string) => number, open: (nodeId: string) => void) {
  const canvas = canvasOf(view);
  if (!canvas?.nodes) return;
  for (const [id, node] of canvas.nodes) {
    const el = node.nodeEl;
    if (!(el instanceof HTMLElement)) continue;
    const count = countFor(id);
    let badge = el.querySelector<HTMLElement>(":scope > .odd-comment-node-badge");
    if (!count) {
      badge?.remove();
      continue;
    }
    if (!badge) {
      badge = el.createDiv({ cls: "odd-comment-node-badge" });
      badge.addEventListener("pointerdown", (e) => e.stopPropagation());
      badge.addEventListener("click", (e) => {
        e.stopPropagation();
        open(id);
      });
    }
    badge.setText(count > 1 ? `💬 ${count}` : "💬");
    badge.setAttr("aria-label", count > 1 ? `${count} comments` : "1 comment");
  }
}

// ---------------------------------------------------------------- comments on a spot (pins)

/** Things on a canvas that aren't empty space: cards, arrows and their labels, toolbars, our pins. */
const NOT_BACKGROUND =
  ".canvas-node, .canvas-edge-label, .canvas-controls, .canvas-card-menu, .canvas-menu-container, .odd-comment-pin";

/**
 * Where a right-click on empty canvas space landed, in canvas coordinates; null if it's on a card,
 * an arrow, a toolbar… or if the canvas API isn't there.
 */
export function backgroundPoint(view: View, e: MouseEvent): { x: number; y: number } | null {
  const canvas = canvasOf(view);
  const wrapper = canvas?.wrapperEl ?? view.containerEl.querySelector<HTMLElement>(".canvas-wrapper");
  const target = e.target;
  if (!canvas || !wrapper || !(target instanceof Element) || !wrapper.contains(target)) return null;
  if (target.closest(NOT_BACKGROUND)) return null;
  // Arrows are SVG paths inside the edges layer (the <svg> itself is just the background).
  if (target instanceof SVGElement && target.tagName.toLowerCase() !== "svg") return null;
  try {
    const p = canvas.posFromEvt?.(e);
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null;
  } catch {
    return null;
  }
}

export interface Pin {
  id: string;
  x: number;
  y: number;
  /** Shown on hover. */
  label: string;
  /** Messages in the thread (a number shows from 2). */
  count: number;
}

/** Draws 💬 pins for comments on a spot, inside the canvas's moving layer (so they pan and zoom with it). */
export function renderPins(
  view: View,
  pins: Pin[],
  handlers: { open: (id: string) => void; menu: (id: string, e: MouseEvent) => void }
) {
  const layer = canvasOf(view)?.canvasEl;
  if (!(layer instanceof HTMLElement)) return;
  let box = layer.querySelector<HTMLElement>(":scope > .odd-comment-pins");
  if (!pins.length) {
    box?.remove();
    return;
  }
  if (!box) box = layer.createDiv({ cls: "odd-comment-pins" });
  const keep = new Set(pins.map((p) => p.id));
  for (const el of Array.from(box.children)) {
    if (!keep.has((el as HTMLElement).dataset.id ?? "")) el.remove();
  }
  for (const p of pins) {
    let pin = box.querySelector<HTMLElement>(`:scope > [data-id="${p.id}"]`);
    if (!pin) {
      pin = box.createDiv({ cls: "odd-comment-pin", attr: { "data-id": p.id } });
      const bubble = pin.createDiv({ cls: "odd-comment-pin-bubble" });
      bubble.createSpan({ cls: "odd-comment-pin-icon", text: "💬" });
      bubble.createSpan({ cls: "odd-comment-pin-count" });
      // Don't let the canvas start a drag or a selection box from the pin.
      pin.addEventListener("pointerdown", (e) => e.stopPropagation());
      pin.addEventListener("dblclick", (e) => e.stopPropagation());
      pin.addEventListener("click", (e) => {
        e.stopPropagation();
        handlers.open(p.id);
      });
      pin.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        handlers.menu(p.id, e);
      });
    }
    pin.style.transform = `translate(${p.x}px, ${p.y}px)`;
    pin.querySelector(".odd-comment-pin-count")?.setText(p.count > 1 ? String(p.count) : "");
    pin.setAttr("aria-label", p.label);
  }
}

/** Shows a spot: zooms the canvas around it and makes its pin blink. */
export function focusPoint(view: View, x: number, y: number, pinId: string): boolean {
  const canvas = canvasOf(view);
  if (!canvas?.zoomToBbox) return false;
  try {
    canvas.zoomToBbox({ minX: x - 400, minY: y - 250, maxX: x + 400, maxY: y + 250 });
  } catch {
    return false;
  }
  const pin = canvas.canvasEl?.querySelector<HTMLElement>(`.odd-comment-pin[data-id="${pinId}"]`);
  if (pin) {
    pin.removeClass("is-flashing");
    void pin.offsetWidth; // restart the animation
    pin.addClass("is-flashing");
  }
  return true;
}
