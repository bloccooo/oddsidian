// A sketch file: a plain SVG picture that also carries the editable shapes (as JSON in
// <metadata>). One description of the drawing (`nodesOf`) feeds both the file and the editor. Pure.
import {
  CANVAS_WIDTH,
  DEFAULT_STYLE,
  type Point,
  type Shape,
  type Sketch,
  TEXT_LINE_HEIGHT,
  anchorOf,
  canvasHeight,
  newId,
  round,
  rotationOf,
  styleFields,
  validRatio
} from "./model";
import { type PathNode, pathData } from "./path";

export interface SvgNode {
  tag: string;
  attrs: Record<string, string | number>;
  text?: string;
  children?: SvgNode[];
}

export const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";
const BORDER = { color: "#d4d4d4", width: 3 };

/** The path of a line, arrow or freehand drawing. */
export function pathOf(shape: Extract<Shape, { type: "line" | "arrow" | "pen" }>): string {
  if (shape.type === "pen") {
    const pts = shape.points.map(([x, y]) => `${round(x)} ${round(y)}`);
    // A single click: a dot (a zero-length line with round caps).
    return pts.length === 1 ? `M ${pts[0]} L ${pts[0]}` : `M ${pts.join(" L ")}`;
  }
  const [ax, ay] = shape.a;
  const [bx, by] = shape.b;
  const line = `M ${round(ax)} ${round(ay)} L ${round(bx)} ${round(by)}`;
  if (shape.type === "line") return line;
  const head = Math.min(Math.hypot(bx - ax, by - ay) * 0.5, shape.width * 3 + 14);
  const angle = Math.atan2(by - ay, bx - ax);
  const wing = (side: number) => {
    const a = angle + Math.PI + side * (Math.PI / 7);
    return `${round(bx + head * Math.cos(a))} ${round(by + head * Math.sin(a))}`;
  };
  return `${line} M ${wing(1)} L ${round(bx)} ${round(by)} L ${wing(-1)}`;
}

/** The `transform` of a turned box or text. */
export function turnOf(shape: Shape): Record<string, string> {
  const degrees = rotationOf(shape);
  if (!degrees || (shape.type !== "rect" && shape.type !== "ellipse" && shape.type !== "text")) return {};
  const [x, y] = anchorOf(shape);
  return { transform: `rotate(${degrees} ${round(x)} ${round(y)})` };
}

/** The outline or area of a shape (not text), without colours: also used to catch clicks. */
export function geometryOf(shape: Exclude<Shape, { type: "text" }>): SvgNode {
  switch (shape.type) {
    case "rect":
      return {
        tag: "rect",
        attrs: { x: shape.x, y: shape.y, width: shape.w, height: shape.h, ...turnOf(shape) }
      };
    case "ellipse":
      return {
        tag: "ellipse",
        attrs: {
          cx: shape.x + shape.w / 2,
          cy: shape.y + shape.h / 2,
          rx: shape.w / 2,
          ry: shape.h / 2,
          ...turnOf(shape)
        }
      };
    case "path":
      return { tag: "path", attrs: { d: pathData(shape.nodes, shape.closed) } };
    default:
      return { tag: "path", attrs: { d: pathOf(shape) } };
  }
}

export function nodeOf(shape: Shape): SvgNode {
  const opacity: Record<string, number> = shape.opacity < 1 ? { opacity: shape.opacity } : {};
  if (shape.type === "text") {
    return {
      tag: "text",
      attrs: {
        "font-family": FONT,
        "font-size": shape.size,
        fill: shape.stroke ?? "none",
        "xml:space": "preserve",
        ...turnOf(shape),
        ...opacity
      },
      children: shape.text.split("\n").map((line, i) => ({
        tag: "tspan",
        // The baseline sits about 0.97 sizes below the top of a 1.25 line.
        attrs: { x: shape.x, y: round(shape.y + shape.size * (0.97 + i * TEXT_LINE_HEIGHT)) },
        text: line
      }))
    };
  }
  const node = geometryOf(shape);
  const filled = styleFields(shape.type).fill;
  return {
    ...node,
    attrs: {
      ...node.attrs,
      fill: (filled && shape.fill) || "none",
      stroke: shape.stroke ?? "none",
      "stroke-width": shape.width,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      ...opacity
    }
  };
}

/** The white sheet and its grey border. */
export function backgroundOf(height: number): SvgNode {
  return {
    tag: "rect",
    attrs: {
      x: BORDER.width / 2,
      y: BORDER.width / 2,
      width: CANVAS_WIDTH - BORDER.width,
      height: height - BORDER.width,
      fill: "#ffffff",
      stroke: BORDER.color,
      "stroke-width": BORDER.width
    }
  };
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Control characters aren't allowed in XML at all: one would stop the picture from showing. */
// eslint-disable-next-line no-control-regex
const cleanText = (s: string) => s.replace(/[\u0000-\u0008\u000b-\u001f￾￿]/g, "");

function stringify(node: SvgNode): string {
  const attrs = Object.entries(node.attrs)
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join("");
  const inner = node.children?.map(stringify).join("") ?? escapeXml(cleanText(node.text ?? ""));
  return inner || node.text !== undefined ? `<${node.tag}${attrs}>${inner}</${node.tag}>` : `<${node.tag}${attrs}/>`;
}

/** JSON that can sit inside CDATA: ">" written as >, so "]]>" can't appear. */
const json = (v: unknown) => JSON.stringify(v).replace(/>/g, "\\u003e");

/** One shape per line, in the data and in the picture, so changes stay readable in git. */
export function writeSketch(sketch: Sketch): string {
  const height = canvasHeight(sketch.ratio);
  const data = [
    `{"version":1,"ratio":${json(sketch.ratio)},"shapes":[`,
    sketch.shapes.map(json).join(",\n"),
    "]}"
  ].join("\n");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_WIDTH}" height="${height}" viewBox="0 0 ${CANVAS_WIDTH} ${height}">`,
    `<metadata id="odd-sketch"><![CDATA[`,
    data,
    `]]></metadata>`,
    stringify(backgroundOf(height)),
    ...sketch.shapes.filter((s) => !s.hidden).map((s) => stringify(nodeOf(s))),
    `</svg>`,
    ""
  ].join("\n");
}

// ---------------------------------------------------------------- reading

const DATA = /<metadata id="odd-sketch"><!\[CDATA\[([\s\S]*?)\]\]><\/metadata>/;

export function isSketch(svg: string): boolean {
  return DATA.test(svg);
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && v.every(num);
const color = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

function parseNode(v: unknown): PathNode | null {
  if (!v || typeof v !== "object") return null;
  const n = v as Record<string, unknown>;
  if (!point(n.p)) return null;
  return { p: n.p, ...(point(n.in) ? { in: n.in } : {}), ...(point(n.out) ? { out: n.out } : {}) };
}

function parseShape(v: unknown): Shape | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const style = {
    id: typeof r.id === "string" && r.id ? r.id : newId(),
    stroke: color(r.stroke) ? r.stroke : null,
    fill: color(r.fill) ? r.fill : null,
    width: num(r.width) ? r.width : DEFAULT_STYLE.width,
    opacity: num(r.opacity) ? Math.min(1, Math.max(0, r.opacity)) : 1,
    size: num(r.size) ? r.size : DEFAULT_STYLE.size,
    ...(r.hidden === true ? { hidden: true } : {}),
    ...(typeof r.group === "string" && r.group ? { group: r.group } : {})
  };
  const turned = num(r.rotation) && r.rotation ? { rotation: r.rotation } : {};
  switch (r.type) {
    case "rect":
    case "ellipse":
      if (!num(r.x) || !num(r.y) || !num(r.w) || !num(r.h)) return null;
      return { ...style, ...turned, type: r.type, x: r.x, y: r.y, w: r.w, h: r.h };
    case "line":
    case "arrow":
      if (!point(r.a) || !point(r.b)) return null;
      return { ...style, type: r.type, a: r.a, b: r.b };
    case "pen": {
      const points = Array.isArray(r.points) ? r.points.filter(point) : [];
      return points.length ? { ...style, type: "pen", points } : null;
    }
    case "path": {
      const nodes = Array.isArray(r.nodes) ? r.nodes.map(parseNode).filter((n): n is PathNode => n !== null) : [];
      return nodes.length > 1 ? { ...style, type: "path", nodes, closed: r.closed === true } : null;
    }
    case "text":
      if (!num(r.x) || !num(r.y) || typeof r.text !== "string" || !r.text.trim()) return null;
      return { ...style, ...turned, type: "text", x: r.x, y: r.y, text: r.text };
    default:
      return null;
  }
}

/** The editable sketch inside an SVG, or null if it isn't one (or can't be read). */
export function readSketch(svg: string): Sketch | null {
  const found = DATA.exec(svg);
  if (!found) return null;
  let data: { ratio?: { w?: unknown; h?: unknown }; shapes?: unknown };
  try {
    data = JSON.parse(found[1]!) as typeof data;
  } catch {
    return null;
  }
  if (!Array.isArray(data.shapes)) return null;
  const ratio = validRatio(Number(data.ratio?.w), Number(data.ratio?.h)) ?? { w: 16, h: 9 };
  return { ratio, shapes: data.shapes.map(parseShape).filter((s): s is Shape => s !== null) };
}
