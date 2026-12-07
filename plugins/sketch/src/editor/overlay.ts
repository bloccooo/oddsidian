// What's drawn over the sketch while editing: the selection box with its resize and rotate
// handles, the points of a path, and the pen tool's preview. Sizes are in screen pixels.
import { turnOf } from "../sketch/file";
import {
  type Bounds,
  type Point,
  type Shape,
  type Side,
  boundsOf,
  localBounds,
  rotationOf,
  unionBounds
} from "../sketch/model";
import { type PathNode, pathData } from "../sketch/path";
import { measureText, svgEl } from "./dom";
import type { EditorState } from "./state";

const HANDLE = 8;
/** How far the rotate knob sits above the box. */
const STEM = 24;
const CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"];
const SIDES: Side[] = [-1, 0, 1];

export interface OverlayView {
  /** Screen pixels per canvas unit. */
  scale: number;
  marquee: Bounds | null;
  /** Where the pointer is while drawing a path. */
  hover: Point | null;
}

export function renderOverlay(overlay: SVGGElement, state: EditorState, view: OverlayView) {
  overlay.replaceChildren();
  const px = 1 / view.scale;
  if (view.marquee) box(overlay, view.marquee, "odd-sketch-marquee", px);
  if (state.draft) return renderDraft(overlay, state.draft, view.hover, px);
  if (state.editing) return renderPoints(overlay, state, px);
  renderSelection(
    overlay,
    state.selected().filter((s) => !s.hidden),
    px
  );
}

const box = (parent: Element, b: Bounds, cls: string, px: number) =>
  svgEl(parent, "rect", { class: cls, x: b.x, y: b.y, width: b.w, height: b.h, "stroke-width": px });

const dot = (parent: Element, [x, y]: Point, cls: string, radius: number, px: number) =>
  svgEl(parent, "circle", { class: cls, cx: x, cy: y, r: radius * px, "stroke-width": px });

function renderSelection(overlay: SVGGElement, selected: Shape[], px: number) {
  if (!selected.length) return;
  const single = selected.length === 1 ? selected[0]! : null;
  if (single?.type === "line" || single?.type === "arrow") {
    for (const end of ["a", "b"] as const) {
      dot(overlay, single[end], "odd-sketch-handle", HANDLE / 2 + 1, px).dataset.end = end;
    }
    return;
  }
  // One turned rectangle, circle or text: its box turns with it.
  const g = svgEl(overlay, "g", single ? turnOf(single) : {});
  const b = single ? localBounds(single, measureText) : unionBounds(selected.map((s) => boundsOf(s, measureText)))!;
  box(g, b, "odd-sketch-outline", px);

  // Rotate: the knob above the box, or just outside any corner.
  const top: Point = [b.x + b.w / 2, b.y];
  const knob: Point = [top[0], top[1] - STEM * px];
  svgEl(g, "line", {
    class: "odd-sketch-outline",
    x1: top[0],
    y1: top[1],
    x2: knob[0],
    y2: knob[1],
    "stroke-width": px
  });
  dot(g, knob, "odd-sketch-knob", HANDLE / 2 + 1, px).dataset.rotate = "";
  const at = (sx: Side, sy: Side): Point => [b.x + ((sx + 1) / 2) * b.w, b.y + ((sy + 1) / 2) * b.h];
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      const [x, y] = at(sx, sy);
      dot(g, [x + sx * 10 * px, y + sy * 10 * px], "odd-sketch-rotate-zone", 9, px).dataset.rotate = "";
    }
  }

  if (!single || single.type === "text") return;
  const size = HANDLE * px;
  for (const sx of SIDES) {
    for (const sy of SIDES) {
      if (!sx && !sy) continue;
      const [x, y] = at(sx, sy);
      const el = box(g, { x: x - size / 2, y: y - size / 2, w: size, h: size }, "odd-sketch-handle", px);
      el.dataset.sx = String(sx);
      el.dataset.sy = String(sy);
      const angle = (Math.atan2(sy, sx) * 180) / Math.PI + rotationOf(single);
      el.style.cursor = CURSORS[(Math.round(angle / 45) + 8) % 4]!;
    }
  }
}

function renderPoints(overlay: SVGGElement, state: EditorState, px: number) {
  const path = state.editedPath();
  if (!path) return;
  const { nodes, closed } = path;
  svgEl(overlay, "path", { class: "odd-sketch-outline", d: pathData(nodes, closed), "stroke-width": px });

  // Curve handles of the picked points and their neighbours.
  const shown = new Set<number>();
  for (const i of state.nodes) {
    for (const j of [i - 1, i, i + 1]) shown.add(closed ? (j + nodes.length) % nodes.length : j);
  }
  for (const i of shown) {
    const node = nodes[i];
    if (!node) continue;
    for (const side of ["in", "out"] as const) {
      const h = node[side];
      if (!h) continue;
      handleLine(overlay, node.p, h, px);
      const el = dot(overlay, h, "odd-sketch-bend", HANDLE / 2, px);
      el.dataset.handle = side;
      el.dataset.index = String(i);
    }
  }
  nodes.forEach((node, i) => {
    const el = dot(overlay, node.p, "odd-sketch-node", HANDLE / 2 + 1, px);
    el.classList.toggle("is-picked", state.nodes.has(i));
    el.dataset.node = String(i);
  });
}

function handleLine(overlay: SVGGElement, a: Point, b: Point, px: number) {
  svgEl(overlay, "line", { class: "odd-sketch-outline", x1: a[0], y1: a[1], x2: b[0], y2: b[1], "stroke-width": px });
}

function renderDraft(overlay: SVGGElement, draft: PathNode[], hover: Point | null, px: number) {
  const last = draft[draft.length - 1]!;
  // The segment a click would add.
  if (hover) {
    svgEl(overlay, "path", {
      class: "odd-sketch-outline",
      d: pathData([last, { p: hover }], false),
      "stroke-width": px
    });
  }
  for (const h of [last.in, last.out]) {
    if (!h) continue;
    handleLine(overlay, last.p, h, px);
    dot(overlay, h, "odd-sketch-bend", HANDLE / 2, px);
  }
  for (const node of draft) dot(overlay, node.p, "odd-sketch-node", HANDLE / 2 + 1, px);
}
