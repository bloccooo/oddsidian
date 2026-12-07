// SVG descriptions → elements, and measuring text with the sketch's font.
import { FONT, type SvgNode } from "../sketch/file";
import type { Measure } from "../sketch/model";

const SVG_NS = "http://www.w3.org/2000/svg";
const XML_NS = "http://www.w3.org/XML/1998/namespace";

export function svgEl<K extends keyof SVGElementTagNameMap>(
  parent: Element,
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const el = parent.ownerDocument.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "xml:space") el.setAttributeNS(XML_NS, k, String(v));
    else el.setAttribute(k, String(v));
  }
  parent.appendChild(el);
  return el;
}

export function appendNode(parent: Element, node: SvgNode): SVGElement {
  const el = svgEl(parent, node.tag as keyof SVGElementTagNameMap, node.attrs);
  if (node.text !== undefined) el.textContent = node.text;
  for (const child of node.children ?? []) appendNode(el, child);
  return el;
}

let context: CanvasRenderingContext2D | null = null;

export const measureText: Measure = (line, size) => {
  context ??= document.createElement("canvas").getContext("2d");
  if (!context) return line.length * size * 0.55;
  context.font = `${size}px ${FONT}`;
  return context.measureText(line).width;
};
