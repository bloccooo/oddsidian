// What the / menu offers. Pure data; main.ts runs them.

import { BLOCK_TYPES, type BlockType } from "./convert";

export type BlockAction =
  | { type: "convert"; to: BlockType }
  | { type: "block"; text: string; cursor: number }
  | { type: "footnote" }
  | { type: "figma" }
  | { type: "gallery" }
  | { type: "image" }
  | { type: "link" }
  /** The computer's emoji picker; only shown where there is one (emoji.ts). */
  | { type: "emoji" }
  /** A method of another Odd plugin; the block only shows when that plugin is on. */
  | { type: "plugin"; method: "oddNewSketch" | "oddScanPaper" };

export interface BlockItem {
  id: string;
  title: string;
  icon: string;
  /** Extra words the search matches ("h1", "todo"…). */
  keywords: string;
  action: BlockAction;
}

const block = (text: string, cursor = text.length): BlockAction => ({ type: "block", text, cursor });

const KEYWORDS: Record<BlockType, string> = {
  text: "paragraph plain",
  h1: "h1 title",
  h2: "h2 subtitle",
  h3: "h3",
  bullet: "ul bullet points",
  numbered: "ol 1.",
  todo: "todo task checklist",
  quote: "blockquote",
  callout: "admonition banner box note warning info tip",
  code: "snippet pre"
};

export const BLOCKS: BlockItem[] = [
  ...BLOCK_TYPES.map((t) => ({
    id: t.type,
    title: t.title,
    icon: t.icon,
    keywords: KEYWORDS[t.type],
    action: { type: "convert", to: t.type } as BlockAction
  })),
  { id: "image", title: "Image", icon: "image", keywords: "img picture photo embed", action: { type: "image" } },
  {
    id: "table",
    title: "Table",
    icon: "table",
    keywords: "grid",
    action: block("| Column 1 | Column 2 |\n| --- | --- |\n|  |  |", 2)
  },
  { id: "divider", title: "Divider", icon: "minus", keywords: "line separator hr rule", action: block("---\n") },
  {
    id: "footnote",
    title: "Footnote",
    icon: "superscript",
    keywords: "reference note citation",
    action: { type: "footnote" }
  },
  {
    id: "link",
    title: "Link to a file",
    icon: "link",
    keywords: "wikilink page note mention @",
    action: { type: "link" }
  },
  {
    id: "emoji",
    title: "Emoji",
    icon: "smile",
    keywords: "",
    action: { type: "emoji" }
  },
  { id: "figma", title: "Figma preview", icon: "view", keywords: "design embed", action: { type: "figma" } },
  {
    id: "gallery",
    title: "Gallery",
    icon: "images",
    keywords: "pictures images photos folder grid",
    action: { type: "gallery" }
  },
  {
    id: "sketch",
    title: "Sketch",
    icon: "pen-tool",
    keywords: "draw drawing diagram",
    action: { type: "plugin", method: "oddNewSketch" }
  },
  {
    id: "scan",
    title: "Scan paper",
    icon: "scan-line",
    keywords: "camera webcam photo",
    action: { type: "plugin", method: "oddScanPaper" }
  }
];

/** Blocks matching what's typed after "/", best first: title start, then word start, then anywhere. */
export function searchBlocks(query: string, items: BlockItem[] = BLOCKS): BlockItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const scored: { item: BlockItem; score: number }[] = [];
  for (const item of items) {
    const title = item.title.toLowerCase();
    const words = `${title} ${item.keywords.toLowerCase()} ${item.id}`;
    let score = -1;
    if (title.startsWith(q)) score = 3;
    else if (new RegExp(`(^|[\\s:])${escapeRe(q)}`).test(words)) score = 2;
    else if (words.includes(q)) score = 1;
    if (score >= 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.item);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
