// What the / menu offers. Pure data; main.ts runs them.

export type BlockAction =
  | { type: "prefix"; prefix: string }
  | { type: "block"; text: string; cursor: number }
  | { type: "callout"; callout: string }
  | { type: "footnote" }
  | { type: "figma" }
  | { type: "gallery" }
  | { type: "link" };

export interface BlockItem {
  id: string;
  title: string;
  icon: string;
  /** Extra words the search matches ("h1", "todo"…). */
  keywords: string;
  action: BlockAction;
}

const block = (text: string, cursor = text.length): BlockAction => ({ type: "block", text, cursor });

export const CALLOUTS: { id: string; title: string; icon: string }[] = [
  { id: "note", title: "Note", icon: "pencil" },
  { id: "info", title: "Info", icon: "info" },
  { id: "tip", title: "Tip", icon: "flame" },
  { id: "success", title: "Success", icon: "check" },
  { id: "question", title: "Question", icon: "help-circle" },
  { id: "warning", title: "Warning", icon: "alert-triangle" },
  { id: "danger", title: "Danger", icon: "zap" },
  { id: "example", title: "Example", icon: "list" },
  { id: "quote", title: "Quote", icon: "quote" }
];

export const BLOCKS: BlockItem[] = [
  {
    id: "text",
    title: "Normal text",
    icon: "pilcrow",
    keywords: "paragraph plain",
    action: { type: "prefix", prefix: "" }
  },
  { id: "h1", title: "Heading 1", icon: "heading-1", keywords: "h1 title", action: { type: "prefix", prefix: "# " } },
  {
    id: "h2",
    title: "Heading 2",
    icon: "heading-2",
    keywords: "h2 subtitle",
    action: { type: "prefix", prefix: "## " }
  },
  { id: "h3", title: "Heading 3", icon: "heading-3", keywords: "h3", action: { type: "prefix", prefix: "### " } },
  {
    id: "bullet",
    title: "Bulleted list",
    icon: "list",
    keywords: "ul bullet points",
    action: { type: "prefix", prefix: "- " }
  },
  {
    id: "numbered",
    title: "Numbered list",
    icon: "list-ordered",
    keywords: "ol 1.",
    action: { type: "prefix", prefix: "1. " }
  },
  {
    id: "todo",
    title: "Checkbox",
    icon: "check-square",
    keywords: "todo task checklist",
    action: { type: "prefix", prefix: "- [ ] " }
  },
  { id: "quote", title: "Quote", icon: "quote", keywords: "blockquote", action: { type: "prefix", prefix: "> " } },
  ...CALLOUTS.filter((c) => c.id !== "quote").map((c) => ({
    id: `callout-${c.id}`,
    title: `Callout: ${c.title}`,
    icon: c.icon,
    keywords: "callout admonition banner box",
    action: { type: "callout", callout: c.id } as BlockAction
  })),
  { id: "code", title: "Code block", icon: "code", keywords: "snippet pre", action: block("```\n\n```", 4) },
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
  { id: "figma", title: "Figma preview", icon: "figma", keywords: "design embed", action: { type: "figma" } },
  {
    id: "gallery",
    title: "Gallery",
    icon: "images",
    keywords: "pictures images photos folder grid",
    action: { type: "gallery" }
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
