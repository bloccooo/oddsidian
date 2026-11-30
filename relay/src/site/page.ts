// HTML of the share site: one page frame, no scripts. Looks close to Obsidian's default theme,
// light/dark from the visitor's system.

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export interface Crumb {
  name: string;
  href?: string;
}

export interface TreeNode {
  name: string;
  href: string;
  current: boolean;
  children?: TreeNode[];
}

export interface Frame {
  siteName: string;
  shareName: string;
  homeHref: string;
  title: string;
  crumbs: Crumb[];
  /** Right side of the title bar: download links. */
  actions: { label: string; href: string }[];
  tree: TreeNode[] | null;
  body: string;
}

export function page(f: Frame): string {
  const crumbs = f.crumbs
    .map((c) => (c.href ? `<a href="${esc(c.href)}">${esc(c.name)}</a>` : `<span>${esc(c.name)}</span>`))
    .join('<span class="sep">/</span>');
  const actions = f.actions.map((a) => `<a class="button" href="${esc(a.href)}">${esc(a.label)}</a>`).join("");
  const tree = f.tree ? `<nav class="tree">${renderTree(f.tree)}</nav>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(f.title)} · ${esc(f.siteName)}</title>
<style>${CSS}</style>
</head>
<body>
<header class="top"><a class="site" href="${esc(f.homeHref)}"><span class="logo">◆</span> ${esc(f.siteName)}</a><span class="share">${esc(f.shareName)}</span></header>
<div class="layout${tree ? " has-tree" : ""}">
${tree}
<main>
<div class="bar"><nav class="crumbs">${crumbs}</nav><div class="actions">${actions}</div></div>
<article class="content">
${f.body}
</article>
</main>
</div>
</body>
</html>`;
}

function renderTree(nodes: TreeNode[]): string {
  return `<ul>${nodes
    .map((n) => {
      const link = `<a href="${esc(n.href)}"${n.current ? ' class="current"' : ""}>${esc(n.name)}</a>`;
      if (!n.children) return `<li>${link}</li>`;
      return `<li><details open><summary>${link}</summary>${renderTree(n.children)}</details></li>`;
    })
    .join("")}</ul>`;
}

export function gonePage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>No longer shared</title>
<style>${CSS}</style>
</head>
<body>
<main class="gone">
<h1>This is no longer shared</h1>
<p>The link may have changed or expired. Ask the person who sent it for a new one.</p>
</main>
</body>
</html>`;
}

const CSS = `
:root {
  color-scheme: light dark;
  --bg: #ffffff; --bg2: #f6f6f6; --border: #e3e3e3; --text: #222222; --muted: #6f6f6f; --faint: #9a9a9a;
  --accent: #7b6cd9; --code: #f3f3f3; --mark: rgba(255, 208, 0, 0.4);
  --red: #e93147; --orange: #ec7500; --yellow: #e0ac00; --green: #08b94e; --cyan: #00bfbc;
  --blue: #086ddd; --purple: #7852ee; --pink: #d53984; --grey: #8d8d86;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #1e1e1e; --bg2: #262626; --border: #363636; --text: #dadada; --muted: #a3a3a3;
    --faint: #777; --accent: #a68af9; --code: #2a2a2a; --mark: rgba(255, 208, 0, 0.3); }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text);
  font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.top { display: flex; align-items: center; gap: 12px; padding: 10px 20px; border-bottom: 1px solid var(--border);
  background: var(--bg2); font-size: 14px; }
.top .site { color: var(--text); font-weight: 600; }
.top .logo { color: var(--accent); }
.top .share { color: var(--muted); }
.top .share::before { content: "·"; margin-right: 12px; }
.layout { display: flex; max-width: 1200px; margin: 0 auto; }
.tree { width: 260px; flex-shrink: 0; padding: 20px 12px; border-right: 1px solid var(--border); font-size: 14px;
  position: sticky; top: 0; max-height: 100vh; overflow: auto; }
.tree ul { list-style: none; margin: 0; padding-left: 12px; }
.tree > ul { padding-left: 0; }
.tree a { color: var(--muted); display: inline-block; padding: 1px 0; }
.tree a.current { color: var(--text); font-weight: 600; }
.tree summary { cursor: pointer; }
main { flex: 1; min-width: 0; padding: 20px 32px 64px; }
.bar { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 8px; font-size: 14px; }
.crumbs { flex: 1; color: var(--muted); }
.crumbs .sep { margin: 0 6px; color: var(--faint); }
.crumbs span:last-child { color: var(--text); }
.button { display: inline-block; padding: 4px 12px; border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); background: var(--bg2); font-size: 13px; margin-left: 6px; }
.button:hover { text-decoration: none; border-color: var(--accent); }
.content { max-width: 760px; }
.content h1, .content h2, .content h3 { line-height: 1.25; margin: 1.4em 0 0.5em; }
.content > h1:first-child { margin-top: 0.3em; }
.content img, .content video { max-width: 100%; height: auto; border-radius: 4px; }
.content pre { background: var(--code); padding: 12px 14px; border-radius: 6px; overflow: auto; font-size: 14px; }
.content code { background: var(--code); padding: 1px 4px; border-radius: 4px; font-size: 0.9em; }
.content pre code { background: none; padding: 0; }
.content blockquote { margin: 1em 0; padding: 0 1em; border-left: 3px solid var(--accent); color: var(--muted); }
.content table { border-collapse: collapse; margin: 1em 0; display: block; overflow: auto; }
.content th, .content td { border: 1px solid var(--border); padding: 4px 10px; }
.content hr { border: none; border-top: 1px solid var(--border); margin: 2em 0; }
.content mark { background: var(--mark); color: inherit; padding: 0 2px; border-radius: 2px; }
.dead-link { color: var(--text); }
.task-list-item { list-style: none; margin-left: -1.4em; }
.task-list-item.is-checked { color: var(--muted); text-decoration: line-through; }
.task-list-item input { margin-right: 6px; }
.callout { --c: var(--blue); margin: 1em 0; padding: 10px 14px; border-radius: 6px;
  background: color-mix(in srgb, var(--c) 10%, transparent); border-left: 3px solid var(--c); }
.callout-title { font-weight: 600; color: var(--c); }
.callout-content > :first-child { margin-top: 4px; }
.callout-content > :last-child { margin-bottom: 0; }
.callout-tip, .callout-success, .callout-check, .callout-done { --c: var(--green); }
.callout-warning, .callout-caution, .callout-attention, .callout-question, .callout-help, .callout-faq { --c: var(--orange); }
.callout-danger, .callout-error, .callout-bug, .callout-failure, .callout-fail, .callout-missing { --c: var(--red); }
.callout-example { --c: var(--purple); }
.callout-quote, .callout-cite { --c: var(--grey); }
${["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink", "grey"]
  .map(
    (c) =>
      `.callout-color-${c} { --c: var(--${c}); } ` +
      `.odd-mark-${c} { background: color-mix(in srgb, var(--${c}) 30%, transparent); } ` +
      `.odd-text-${c} { color: var(--${c}); }`
  )
  .join("\n")}
.embed-note { border-left: 2px solid var(--border); padding: 0 0 0 16px; margin: 1em 0; }
.embed-note-title { font-size: 13px; color: var(--muted); }
.embed-pdf { width: 100%; height: 80vh; border: 1px solid var(--border); border-radius: 6px; }
.embed-file, .embed-figma { display: inline-block; padding: 6px 12px; border: 1px solid var(--border); border-radius: 6px; }
.embed-figma a { margin-left: 8px; }
.gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--gallery-size, 160px), 1fr)); gap: 8px; margin: 1em 0; }
.gallery img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 4px; }
.footnotes { font-size: 14px; color: var(--muted); }
.listing { width: 100%; border-collapse: collapse; font-size: 15px; display: table; }
.listing td { border: none; border-bottom: 1px solid var(--border); padding: 8px 6px; }
.listing td.size, .listing td.date { color: var(--muted); white-space: nowrap; text-align: right; font-size: 13px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; }
.grid a { display: block; color: var(--muted); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.grid img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 4px; display: block; margin-bottom: 4px; }
.viewer-image { max-width: 100%; }
.viewer-pdf { width: 100%; height: 85vh; border: 1px solid var(--border); border-radius: 6px; }
.file-card { padding: 24px; border: 1px solid var(--border); border-radius: 8px; color: var(--muted); }
.file-card strong { color: var(--text); }
.folder-note { margin-bottom: 2em; padding-bottom: 1em; border-bottom: 1px solid var(--border); }
.gone { max-width: 520px; margin: 18vh auto; padding: 0 24px; text-align: center; }
.gone p { color: var(--muted); }
@media (max-width: 760px) { .tree { display: none; } main { padding: 16px; } }
`;
