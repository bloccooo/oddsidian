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
