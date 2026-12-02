// Shapes → SVG. The SVG's viewBox is the picture's size in pixels and it's stretched over the
// picture, so shapes (stored as fractions) scale with it at any size.
import { COLORS, type Shape, type TextShape, haloOf } from "./shapes";

const SVG_NS = "http://www.w3.org/2000/svg";
const XHTML_NS = "http://www.w3.org/1999/xhtml";

/** Line height of drawn text, as a multiple of the font size. */
export const TEXT_LINE_HEIGHT = 1.25;

export function svgEl<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = parent.ownerDocument.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent.appendChild(el);
  return el;
}

/** An SVG stretched over a picture of `w` × `h` pixels. */
export function drawingSvg(parent: HTMLElement, cls: string, w: number, h: number): SVGSVGElement {
  const svg = svgEl(parent, "svg", { class: cls, preserveAspectRatio: "none" });
  setViewBox(svg, w, h);
  return svg;
}

export function setViewBox(svg: SVGSVGElement, w: number, h: number) {
  svg.setAttribute("viewBox", `0 0 ${Math.max(1, w)} ${Math.max(1, h)}`);
}

/** Stroke width in picture pixels. */
function strokeOf(shape: Shape, w: number): number {
  return Math.max(0.5, shape.s * w);
}

/** The outline of a line-like shape as an SVG path, in picture pixels. */
export function shapePath(shape: Exclude<Shape, TextShape>, w: number, h: number): string {
  const f = (n: number) => Math.round(n * 100) / 100;
  if (shape.t === "pen") {
    const pts = shape.p.map(([x, y]) => `${f(x * w)} ${f(y * h)}`);
    // A single click: a dot (a zero-length line with round caps).
    return pts.length === 1 ? `M ${pts[0]} L ${pts[0]}` : `M ${pts.join(" L ")}`;
  }
  const ax = shape.a[0] * w;
  const ay = shape.a[1] * h;
  const bx = shape.b[0] * w;
  const by = shape.b[1] * h;
  if (shape.t === "rect") {
    const x1 = Math.min(ax, bx);
    const x2 = Math.max(ax, bx);
    const y1 = Math.min(ay, by);
    const y2 = Math.max(ay, by);
    return `M ${f(x1)} ${f(y1)} H ${f(x2)} V ${f(y2)} H ${f(x1)} Z`;
  }
  if (shape.t === "ellipse") {
    const cx = (ax + bx) / 2;
    const cy = (ay + by) / 2;
    const rx = Math.abs(bx - ax) / 2;
    const ry = Math.abs(by - ay) / 2;
    return (
      `M ${f(cx - rx)} ${f(cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} ` +
      `A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`
    );
  }
  // Arrow: the line, then a head of two short strokes at the end.
  const len = Math.hypot(bx - ax, by - ay);
  const head = Math.min(len * 0.5, strokeOf(shape, w) * 3.5 + w * 0.012);
  const angle = Math.atan2(by - ay, bx - ax);
  const wing = (side: number) => {
    const a = angle + Math.PI + side * (Math.PI / 7);
    return `${f(bx + head * Math.cos(a))} ${f(by + head * Math.sin(a))}`;
  };
  return `M ${f(ax)} ${f(ay)} L ${f(bx)} ${f(by)} M ${wing(1)} L ${f(bx)} ${f(by)} L ${wing(-1)}`;
}

/** Font, colour and edge of drawn text; the text box editor uses it too, so typing looks like the result. */
export function styleText(el: HTMLElement, shape: Pick<TextShape, "c" | "s">, w: number) {
  const size = shape.s * w;
  el.style.fontSize = `${size}px`;
  el.style.lineHeight = String(TEXT_LINE_HEIGHT);
  el.style.color = COLORS[shape.c];
  const halo = haloOf(shape.c);
  const edge = Math.max(1, size * 0.06);
  el.style.textShadow = halo
    ? `${edge}px 0 0 ${halo}, -${edge}px 0 0 ${halo}, 0 ${edge}px 0 ${halo}, 0 -${edge}px 0 ${halo}`
    : "";
}

/** Draws one shape into `parent` (an SVG or a group). */
export function renderShape(parent: SVGElement, shape: Shape, w: number, h: number): SVGElement {
  const g = svgEl(parent, "g", { class: `odd-drawing-shape is-${shape.t}` });
  if (shape.t === "text") {
    const x = shape.a[0] * w;
    const y = shape.a[1] * h;
    const fo = svgEl(g, "foreignObject", {
      x,
      y,
      width: Math.max(1, (shape.b[0] - shape.a[0]) * w),
      height: Math.max(shape.s * w * TEXT_LINE_HEIGHT, (shape.b[1] - shape.a[1]) * h)
    });
    const div = parent.ownerDocument.createElementNS(XHTML_NS, "div") as HTMLDivElement;
    div.className = "odd-drawing-text";
    div.textContent = shape.text;
    styleText(div, shape, w);
    fo.appendChild(div);
    return g;
  }
  const d = shapePath(shape, w, h);
  const width = strokeOf(shape, w);
  const halo = haloOf(shape.c);
  if (halo) {
    svgEl(g, "path", { d, stroke: halo, "stroke-width": width + Math.max(width * 0.8, w * 0.0015) });
  }
  svgEl(g, "path", { d, stroke: COLORS[shape.c], "stroke-width": width });
  return g;
}

export function renderShapes(parent: SVGElement, shapes: Shape[], w: number, h: number) {
  for (const s of shapes) renderShape(parent, s, w, h);
}
