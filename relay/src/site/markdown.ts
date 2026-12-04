// Obsidian-flavoured markdown → HTML for the share site.
//
// Scope (SHARE-SITE.md §4): CommonMark + GFM tables/strikethrough, wikilinks and markdown links
// (only to what the visitor may open, otherwise plain text), embeds (images with `|width`, PDFs,
// video, audio, transcluded notes and sections, Figma cards), callouts incl. Odd Edits'
// `> [!note|red rocket]` colours, `==highlight==` incl. `==red:…==` / `==red-text:…==`, tasks,
// footnotes, ```gallery blocks, heading anchors. Odd Comments markers `[💬id]` are removed,
// properties (frontmatter) hidden. Raw HTML in notes is shown as text (no scripts on the site).
import markdownIt, { type MarkdownIt } from "markdown-it";
import footnote from "markdown-it-footnote";
import type { RendererRule, StateCore, StateInline, Token } from "markdown-it";
import { fileKind, splitLinkTarget } from "@oddsidian/shared";

type RenderRule = RendererRule;
type Rule = (
  tokens: Token[],
  idx: number,
  opts: Parameters<RendererRule>[2],
  env: Env,
  self: Parameters<RendererRule>[4]
) => string;
/** A render rule that gets our `Env` (markdown-it types it loosely). */
const rule =
  (fn: Rule): RendererRule =>
  (tokens, idx, opts, env, self) =>
    fn(tokens, idx, opts, env as unknown as Env, self);

/** What the renderer may show; everything is decided by the share site. */
export interface NoteContext {
  /** Vault path a link may open (a page of the share), or null → plain text. */
  linkTo(target: string, from: string): string | null;
  /** Vault path an embed may show (reachable from the share), or null → left out. */
  embed(target: string, from: string): string | null;
  /** Page URL of a vault path. */
  pageUrl(path: string): string;
  /** URL of the file's bytes (images, video…). */
  rawUrl(path: string): string;
  /** Text of a reachable file (transcluded notes, Figma cards), or null. */
  readText(path: string): string | null;
  /** Pictures shown by a ```gallery line (a folder or a picture), already filtered to reachable ones. */
  galleryImages?(target: string, from: string, subfolders: boolean): string[];
}

// A type (not an interface) so it fits markdown-it's `Env` index signature.
type Env = {
  ctx: NoteContext;
  /** The note being rendered (links resolve from its folder). */
  from: string;
  /** Notes being transcluded, to stop loops. */
  stack: string[];
  /** Whether each open markdown link was turned into plain text. */
  links: boolean[];
  /** Heading ids already used in this note. */
  ids: Map<string, number>;
};

export const HIGHLIGHT_COLORS = ["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "grey"] as const;
const COLOR_PREFIX = new RegExp(`^(${HIGHLIGHT_COLORS.join("|")})(-text)?:(?=\\S)`);
const MAX_EMBED_DEPTH = 3;

const md: MarkdownIt = markdownIt({ html: false, linkify: true, typographer: false, breaks: false });
md.use(footnote as unknown as (m: MarkdownIt) => void);
md.use(wikilinks);
md.use(highlights);
md.use(callouts);
md.use(tasks);
md.use(headingIds);
md.use(links);
md.use(galleryFence);

/** Renders a note. `path` is its vault path (links resolve from its folder). */
export function renderNote(src: string, path: string, ctx: NoteContext): string {
  return renderWithEnv(prepareSource(src), { ctx, from: path, stack: [path], links: [], ids: new Map() });
}

function renderWithEnv(src: string, env: Env): string {
  return md.render(src, env);
}

/** Drops the properties block and Odd Comments markers. */
export function prepareSource(src: string): string {
  return stripFrontmatter(src).replace(/ ?\[💬[A-Za-z0-9_-]{1,64}\]/gu, "");
}

export function stripFrontmatter(src: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(src);
  return m ? src.slice(m[0].length) : src;
}

/** The `icon:` property (Odd Explorer's page icon), or "". Only simple one-line values. */
export function frontmatterIcon(src: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src);
  if (!m) return "";
  const line = /^icon:[ \t]*["']?([^"'\r\n]{1,16})["']?[ \t]*$/m.exec(m[1]!);
  return line ? line[1]!.trim() : "";
}

/** Anchor id of a heading, also used for `[[Note#Heading]]` links. */
export function headingSlug(text: string): string {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}_-]/gu, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "section"
  );
}

/** The part of a note under `# heading` (until the next heading of the same or a higher level). */
export function extractSection(src: string, heading: string): string | null {
  const want = headingSlug(heading.replace(/^#+/, ""));
  const lines = src.split(/\r?\n/);
  let start = -1;
  let level = 0;
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (!h) continue;
    if (start === -1) {
      if (headingSlug(h[2]!) === want) {
        start = i;
        level = h[1]!.length;
      }
    } else if (h[1]!.length <= level) {
      return lines.slice(start, i).join("\n");
    }
  }
  return start === -1 ? null : lines.slice(start).join("\n");
}

const esc = (s: string) => md.utils.escapeHtml(s);
const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const noteTitle = (p: string) => basename(p).replace(/\.md$/i, "");

// ---------------------------------------------------------------- wikilinks + embeds

function wikilinks(m: MarkdownIt) {
  m.inline.ruler.before("link", "wikilink", (state: StateInline, silent: boolean) => {
    const src = state.src;
    let pos = state.pos;
    const embed = src.charCodeAt(pos) === 0x21; /* ! */
    if (embed) pos++;
    if (src.charCodeAt(pos) !== 0x5b || src.charCodeAt(pos + 1) !== 0x5b) return false;
    const end = src.indexOf("]]", pos + 2);
    if (end === -1 || end > state.posMax) return false;
    const inner = src.slice(pos + 2, end);
    if (!inner.trim() || inner.includes("\n") || inner.includes("[")) return false;
    if (!silent) {
      const token = state.push(embed ? "wikiembed" : "wikilink", "", 0);
      token.content = inner;
    }
    state.pos = end + 2;
    return true;
  });
  // A paragraph holding just one embed renders without <p> (a note or PDF can't sit in one).
  m.core.ruler.after("inline", "odd_embed_blocks", (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 1; i < tokens.length - 1; i++) {
      const kids = tokens[i]!.children;
      if (tokens[i - 1]!.type !== "paragraph_open" || tokens[i]!.type !== "inline" || !kids) continue;
      const real = kids.filter((k) => !(k.type === "text" && !k.content.trim()) && k.type !== "softbreak");
      if (real.length !== 1 || real[0]!.type !== "wikiembed") continue;
      tokens[i - 1]!.hidden = true;
      tokens[i + 1]!.hidden = true;
    }
  });
  m.renderer.rules.wikilink = rule((tokens, idx, _o, env) => {
    const { path, subpath, alias } = splitLinkTarget(tokens[idx]!.content.replace(/\\\|/g, "|"));
    const sub = subpath.replace(/^#\^?/, "");
    const text = alias || (path ? noteTitle(path) + (sub ? ` › ${sub}` : "") : sub);
    if (!path && subpath.startsWith("#") && !subpath.startsWith("#^")) {
      return `<a class="internal-link" href="#${esc(headingSlug(subpath.slice(1)))}">${esc(text)}</a>`;
    }
    const hit = env.ctx.linkTo(path, env.from);
    if (!hit) return `<span class="dead-link">${esc(text)}</span>`;
    const anchor = subpath.startsWith("#") && !subpath.startsWith("#^") ? `#${headingSlug(subpath.slice(1))}` : "";
    return `<a class="internal-link" href="${esc(env.ctx.pageUrl(hit) + anchor)}">${esc(text)}</a>`;
  });
  m.renderer.rules.wikiembed = rule((tokens, idx, _o, env) => {
    const { path, subpath, alias } = splitLinkTarget(tokens[idx]!.content.replace(/\\\|/g, "|"));
    return embedHtml(path, subpath, alias, env);
  });
}

/** `300` or `300x200` → size attributes. */
function sizeAttrs(alias: string): string | null {
  const m = /^(\d{1,5})(?:x(\d{1,5}))?$/.exec(alias.trim());
  if (!m) return null;
  return ` width="${m[1]}"${m[2] ? ` height="${m[2]}"` : ""}`;
}

function embedHtml(target: string, subpath: string, alias: string, env: Env): string {
  if (!target) return "";
  const path = env.ctx.embed(target, env.from);
  if (!path) return "";
  const raw = esc(env.ctx.rawUrl(path));
  switch (fileKind(path)) {
    case "image": {
      const size = sizeAttrs(alias);
      const alt = esc(size || !alias ? noteTitle(path) : alias);
      return `<img class="embed-image" src="${raw}" alt="${alt}" loading="lazy"${size ?? ""}>`;
    }
    case "pdf":
      return `<iframe class="embed-pdf" src="${raw}" title="${esc(basename(path))}"></iframe>`;
    case "video":
      return `<video class="embed-video" src="${raw}" controls preload="metadata"></video>`;
    case "audio":
      return `<audio class="embed-audio" src="${raw}" controls preload="metadata"></audio>`;
    case "markdown":
      return noteEmbed(path, subpath, env);
    default:
      if (path.toLowerCase().endsWith(".figma")) return figmaCard(path, env);
      return fileCard(path, env);
  }
}

function fileCard(path: string, env: Env): string {
  const page = env.ctx.linkTo(path, env.from);
  const href = esc(page ? env.ctx.pageUrl(page) : `${env.ctx.rawUrl(path)}&download=1`);
  return `<a class="embed-file" href="${href}">📄 ${esc(basename(path))}</a>`;
}

function noteEmbed(path: string, subpath: string, env: Env): string {
  if (env.stack.length > MAX_EMBED_DEPTH || env.stack.includes(path)) return fileCard(path, env);
  const text = env.ctx.readText(path);
  if (text === null) return "";
  let src = prepareSource(text);
  if (subpath.startsWith("#") && !subpath.startsWith("#^")) {
    const section = extractSection(src, subpath.slice(1));
    if (section === null) return "";
    src = section;
  }
  const inner = renderWithEnv(src, { ...env, from: path, stack: [...env.stack, path], links: [], ids: env.ids });
  const page = env.ctx.linkTo(path, env.from);
  const title = esc(noteTitle(path));
  const head = page ? `<a href="${esc(env.ctx.pageUrl(page))}">${title}</a>` : title;
  return `<div class="embed-note"><div class="embed-note-title">${head}</div>${inner}</div>`;
}

function figmaCard(path: string, env: Env): string {
  let name = noteTitle(path).replace(/\.figma$/i, "");
  let url = "";
  try {
    const data = JSON.parse(env.ctx.readText(path) ?? "{}") as { name?: unknown; url?: unknown };
    if (typeof data.name === "string" && data.name.trim()) name = data.name.trim();
    if (typeof data.url === "string" && /^https:\/\/([\w-]+\.)?figma\.com\//.test(data.url)) url = data.url;
  } catch {
    // not JSON: just the name
  }
  const link = url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open in Figma</a>` : "";
  return `<div class="embed-figma"><span>🎨 ${esc(name)}</span>${link}</div>`;
}

// ---------------------------------------------------------------- markdown links + images

function isExternal(href: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(href);
}

function links(m: MarkdownIt) {
  const defaultOpen: RenderRule =
    m.renderer.rules.link_open ?? ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
  const defaultClose: RenderRule =
    m.renderer.rules.link_close ?? ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
  m.renderer.rules.link_open = rule((tokens, idx, opts, env, self) => {
    const token = tokens[idx]!;
    const href = String(token.attrGet("href") ?? "");
    let dead = false;
    if (isExternal(href)) {
      token.attrSet("target", "_blank");
      token.attrSet("rel", "noopener noreferrer");
    } else if (href.startsWith("#")) {
      token.attrSet("href", `#${headingSlug(safeDecode(href.slice(1)))}`);
    } else {
      const { path, subpath } = splitLinkTarget(href);
      const hit = env.ctx.linkTo(path, env.from);
      if (hit) {
        const anchor = subpath.startsWith("#") ? `#${headingSlug(safeDecode(subpath.slice(1)))}` : "";
        token.attrSet("href", env.ctx.pageUrl(hit) + anchor);
        token.attrJoin("class", "internal-link");
      } else dead = true;
    }
    env.links.push(dead);
    return dead ? '<span class="dead-link">' : defaultOpen(tokens, idx, opts, env, self);
  });
  m.renderer.rules.link_close = rule((tokens, idx, opts, env, self) =>
    env.links.pop() ? "</span>" : defaultClose(tokens, idx, opts, env, self)
  );

  m.renderer.rules.image = rule((tokens, idx, opts, env) => {
    const token = tokens[idx]!;
    const src = String(token.attrGet("src") ?? "");
    const altText = token.children ? m.renderer.renderInlineAsText(token.children, opts, {}) : token.content;
    const [alt, size] = altText.split("|");
    const sizes = size ? sizeAttrs(size) : null;
    if (/^https?:\/\//i.test(src)) {
      return `<img src="${esc(src)}" alt="${esc(alt ?? "")}" loading="lazy"${sizes ?? ""}>`;
    }
    if (isExternal(src)) return "";
    return embedHtml(safeDecode(src), "", size ?? alt ?? "", env);
  });
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// ---------------------------------------------------------------- ==highlight== (+ Odd Edits colours)

function highlights(m: MarkdownIt) {
  m.inline.ruler.before("emphasis", "odd_highlight", (state: StateInline, silent: boolean) => {
    const start = state.pos;
    const src = state.src;
    if (src.charCodeAt(start) !== 0x3d || src.charCodeAt(start + 1) !== 0x3d) return false;
    if (src.charCodeAt(start + 2) === 0x3d) return false;
    const end = src.indexOf("==", start + 2);
    if (end === -1 || end === start + 2 || end + 2 > state.posMax) return false;
    let contentStart = start + 2;
    if (silent) {
      state.pos = end + 2;
      return true;
    }
    const color = COLOR_PREFIX.exec(src.slice(contentStart, end));
    const open = state.push("mark_open", "mark", 1);
    if (color) {
      open.attrSet("class", color[2] ? `odd-text odd-text-${color[1]}` : `odd-mark odd-mark-${color[1]}`);
      contentStart += color[0].length;
    }
    const max = state.posMax;
    state.pos = contentStart;
    state.posMax = end;
    state.md.inline.tokenize(state);
    state.pos = end + 2;
    state.posMax = max;
    const close = state.push("mark_close", "mark", -1);
    if (color?.[2]) {
      open.tag = "span";
      close.tag = "span";
    }
    return true;
  });
}

// ---------------------------------------------------------------- callouts

const CALLOUT_RE = /^\[!([\w-]+)(?:\|([^\]]*))?\]([+-]?)[ \t]*(.*)$/;

function callouts(m: MarkdownIt) {
  // Before inline parsing: the first line of the quote's first paragraph is still raw text.
  m.core.ruler.before("inline", "odd_callout", (state: StateCore) => {
    const tokens = state.tokens;
    const stack: Token[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (t.type === "blockquote_open") {
        stack.push(t);
        const p = tokens[i + 1];
        const inline = tokens[i + 2];
        if (p?.type !== "paragraph_open" || inline?.type !== "inline") continue;
        const [first, ...rest] = inline.content.split("\n");
        const match = CALLOUT_RE.exec(first ?? "");
        if (!match) continue;
        const type = match[1]!.toLowerCase();
        const words = (match[2] ?? "").trim().split(/\s+/);
        const color = words.find((w) => (HIGHLIGHT_COLORS as readonly string[]).includes(w)) ?? "";
        t.meta = { callout: { type, color, title: match[4] || type.charAt(0).toUpperCase() + type.slice(1) } };
        if (rest.length) inline.content = rest.join("\n");
        else {
          // Title only: drop the empty paragraph.
          tokens.splice(i + 1, 3);
        }
      } else if (t.type === "blockquote_close") {
        const open = stack.pop();
        if (open?.meta?.callout) t.meta = { callout: true };
      }
    }
  });
  m.renderer.rules.blockquote_open = (tokens, idx, opts, _env, self) => {
    const c = tokens[idx]!.meta?.callout as { type: string; color: string; title: string } | undefined;
    if (!c) return self.renderToken(tokens, idx, opts);
    const cls = `callout callout-${esc(c.type)}${c.color ? ` callout-color-${c.color}` : ""}`;
    return `<div class="${cls}"><div class="callout-title">${esc(c.title)}</div><div class="callout-content">\n`;
  };
  m.renderer.rules.blockquote_close = (tokens, idx, opts, _env, self) =>
    tokens[idx]!.meta?.callout ? "</div></div>\n" : self.renderToken(tokens, idx, opts);
}

// ---------------------------------------------------------------- tasks

function tasks(m: MarkdownIt) {
  m.core.ruler.after("inline", "odd_tasks", (state: StateCore) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i]!;
      if (inline.type !== "inline" || tokens[i - 1]!.type !== "paragraph_open") continue;
      if (tokens[i - 2]!.type !== "list_item_open") continue;
      const first = inline.children?.[0];
      const match = first?.type === "text" ? /^\[([ xX/-])\][ \t]/.exec(first.content) : null;
      if (!first || !match) continue;
      first.content = first.content.slice(match[0].length);
      const box = new state.Token("html_inline", "", 0);
      const done = match[1] !== " ";
      box.content = `<input type="checkbox" disabled${done ? " checked" : ""}> `;
      inline.children!.unshift(box);
      tokens[i - 2]!.attrJoin("class", done ? "task-list-item is-checked" : "task-list-item");
    }
  });
}

// ---------------------------------------------------------------- heading anchors

function headingIds(m: MarkdownIt) {
  m.core.ruler.after("inline", "odd_heading_ids", (state: StateCore) => {
    const env = state.env as Env;
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length - 1; i++) {
      if (tokens[i]!.type !== "heading_open") continue;
      const base = headingSlug(tokens[i + 1]!.content);
      const n = env.ids?.get(base) ?? 0;
      env.ids?.set(base, n + 1);
      tokens[i]!.attrSet("id", n ? `${base}-${n}` : base);
    }
  });
}

// ---------------------------------------------------------------- ```gallery

/** A ```gallery block: one picture or folder per line, plus `size:` and `subfolders:` options. */
interface Gallery {
  targets: string[];
  size: number;
  subfolders: boolean;
}

function parseGallery(content: string): Gallery {
  const g: Gallery = { targets: [], size: 160, subfolders: false };
  for (const raw of content.split("\n")) {
    const line = raw.trim();
    const opt = /^(size|subfolders):\s*(.+)$/i.exec(line);
    if (opt) {
      if (opt[1]!.toLowerCase() === "size") g.size = Math.min(600, Math.max(60, Number(opt[2]) || 160));
      else g.subfolders = /^(yes|true|on)$/i.test(opt[2]!.trim());
      continue;
    }
    const target = line.replace(/^!?\[\[(.*)\]\]$/, "$1");
    if (target) g.targets.push(target);
  }
  return g;
}

const isGalleryFence = (t: Token) => t.type === "fence" && t.info.trim() === "gallery";

function galleryFence(m: MarkdownIt) {
  const fence = m.renderer.rules.fence!;
  m.renderer.rules.fence = rule((tokens, idx, opts, env, self) => {
    const token = tokens[idx]!;
    if (!isGalleryFence(token)) return fence(tokens, idx, opts, env, self);
    const { targets, size, subfolders } = parseGallery(token.content);
    const found = targets.flatMap((t) => env.ctx.galleryImages?.(t, env.from, subfolders) ?? []);
    const items = [...new Set(found)]
      .map((p) => `<a href="${esc(env.ctx.rawUrl(p))}"><img src="${esc(env.ctx.rawUrl(p))}" alt="" loading="lazy"></a>`)
      .join("");
    return `<div class="gallery" style="--gallery-size:${size}px">${items}</div>\n`;
  });
}

// ---------------------------------------------------------------- what a note embeds (share reachability)

/**
 * Embed targets of a note without rendering it: `![[x]]`, `![](x)` and ```gallery lines
 * (gallery folders come back as-is: the caller expands them). Uses the same parser as the
 * renderer, so what the share site lets visitors download is exactly what the page shows
 * (nothing from code blocks or inline code).
 */
export function noteEmbeds(src: string): { embeds: string[]; gallery: { target: string; subfolders: boolean }[] } {
  const embeds: string[] = [];
  const gallery: { target: string; subfolders: boolean }[] = [];
  const walk = (tokens: Token[]) => {
    for (const t of tokens) {
      if (t.type === "wikiembed") {
        embeds.push(splitLinkTarget(t.content.replace(/\\\|/g, "|")).path);
      } else if (t.type === "image") {
        const href = String(t.attrGet("src") ?? "");
        if (!isExternal(href)) embeds.push(safeDecode(href));
      } else if (isGalleryFence(t)) {
        const { targets, subfolders } = parseGallery(t.content);
        for (const target of targets) gallery.push({ target, subfolders });
      }
      if (t.children) walk(t.children);
    }
  };
  walk(md.parse(prepareSource(src), {}));
  return { embeds: embeds.filter(Boolean), gallery };
}
