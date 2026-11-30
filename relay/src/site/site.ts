// The share site: `/<vault>/s/<slug>-<token>/<vault path>` (SHARE-SITE.md §3–4).
//
// Everything is read from the relay's clone of the vault, i.e. what's pushed to `main`. Per
// served commit, the file list is computed once; per share, what its link may reach. Anything
// else answers the same "no longer shared" page (404), so nothing can be probed.
import {
  type Share,
  contentType,
  coveringPath,
  fileKind,
  isShareExpired,
  isoDay,
  listedFiles,
  parseShare,
  parseShareLinkId,
  pathCovers,
  reachableFiles,
  resolveLink,
  sharePath
} from "@oddsidian/shared";
import { noteEmbeds, renderNote } from "@oddsidian/shared/markdown";
import type { Context, Hono } from "hono";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { tokenMatches } from "../auth";
import type { VaultMirror } from "../vault-mirror";
import { type Crumb, type TreeNode, esc, gonePage, page } from "./page";

/** Bigger text files are offered as downloads only. */
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_TREE_FILES = 400;

interface Access {
  listed: Set<string>;
  reachable: Set<string>;
}

interface Snapshot {
  head: string;
  files: Set<string>;
  folders: Set<string>;
  siteName: string;
  /** Embeds per note, as vault paths (resolved). */
  embeds: Map<string, string[]>;
  /** Per share (slug + token + paths): what the link reaches. */
  access: Map<string, Access>;
}

const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'none'; img-src 'self' https: data:; media-src 'self'; style-src 'unsafe-inline'; " +
    "frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
};

/** Formats the browser shows itself; everything else is served sandboxed (no scripts, own origin). */
const INERT_KINDS = new Set(["image", "pdf", "video", "audio"]);

export class ShareSite {
  private snapshots = new Map<string, Promise<Snapshot>>();

  constructor(private readonly vaults: Map<string, VaultMirror>) {}

  register(app: Hono) {
    app.get("/:vault/s/:id", (c) => c.redirect(`${new URL(c.req.url).pathname}/`, 301));
    app.get("/:vault/s/:id/*", (c) => this.handle(c));
  }

  private gone(c: Context) {
    return c.body(gonePage(), 404, PAGE_HEADERS);
  }

  private async handle(c: Context): Promise<Response> {
    const vault = this.vaults.get(c.req.param("vault") ?? "");
    const id = c.req.param("id") ?? "";
    const link = parseShareLinkId(id);
    if (!vault || !link) return this.gone(c);
    const snap = await this.snapshot(vault);
    if (!snap) return this.gone(c);

    const share = this.readShare(vault, snap, link.slug);
    if (!share || !tokenMatches(link.token, [share.token]) || isShareExpired(share, isoDay(new Date()))) {
      return this.gone(c);
    }
    const access = this.access(vault, snap, share);
    const base = `/${encodeURIComponent(vault.config.name)}/s/${id}/`;
    const url = new URL(c.req.url);
    const rest = url.pathname.slice(base.length);
    let target: string;
    try {
      target = rest
        .split("/")
        .filter(Boolean)
        .map((s) => decodeURIComponent(s))
        .join("/");
    } catch {
      return this.gone(c);
    }

    const ctx = new ShareView(vault, snap, share, access, base);
    if (url.searchParams.has("raw")) {
      if (!access.reachable.has(target)) return this.gone(c);
      return this.raw(c, vault, target, url.searchParams.has("download"));
    }
    if (!target) return ctx.landing(c);
    if (access.listed.has(target)) return ctx.filePage(c, target);
    if (snap.folders.has(target) && coveringPath(share, target)) return ctx.folderPage(c, target);
    return this.gone(c);
  }

  // ---------------------------------------------------------------- data

  /** The served commit's file list (built once per commit), or null before the first clone. */
  private snapshot(vault: VaultMirror): Promise<Snapshot | null> {
    const head = vault.status().head;
    if (!head) return Promise.resolve(null);
    const key = vault.config.name;
    const cached = this.snapshots.get(key);
    const next = (async (): Promise<Snapshot> => {
      const prev = await cached?.catch(() => null);
      if (prev && prev.head === head) return prev;
      const list = (await vault.listFiles()) ?? [];
      const files = new Set(list);
      const folders = new Set<string>();
      for (const f of list) {
        const parts = f.split("/");
        for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
      }
      return { head, files, folders, siteName: readSiteName(vault), embeds: new Map(), access: new Map() };
    })();
    this.snapshots.set(key, next);
    return next;
  }

  private readShare(vault: VaultMirror, snap: Snapshot, slug: string): Share | null {
    const file = sharePath(slug);
    if (!snap.files.has(file)) return null;
    const text = readText(vault, file);
    return text === null ? null : parseShare(text, slug);
  }

  private access(vault: VaultMirror, snap: Snapshot, share: Share): Access {
    const key = `${share.slug}\n${share.token}\n${share.paths.join("\n")}`;
    let a = snap.access.get(key);
    if (!a) {
      const listed = listedFiles(share, snap.files);
      // Embed paths are already resolved: "/" makes resolveLink take them as they are.
      const reachable = reachableFiles(listed, snap.files, (p) => embedsOf(vault, snap, p).map((e) => `/${e}`));
      a = { listed, reachable };
      snap.access.set(key, a);
    }
    return a;
  }

  // ---------------------------------------------------------------- raw files

  private raw(c: Context, vault: VaultMirror, target: string, download: boolean): Response {
    const file = path.join(vault.dir, target);
    const size = regularFileSize(file);
    if (size === null) return this.gone(c);
    const kind = fileKind(target);
    const headers: Record<string, string> = {
      "Content-Type": contentType(target),
      "Cache-Control": "private, no-cache",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
      // SVG and HTML can run scripts: sandboxed, they can't touch this site.
      "Content-Security-Policy":
        INERT_KINDS.has(kind) && !target.toLowerCase().endsWith(".svg")
          ? "frame-ancestors 'self'"
          : "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-ancestors 'self'"
    };
    if (download) {
      const name = target.slice(target.lastIndexOf("/") + 1);
      headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
    }

    let start = 0;
    let end = size - 1;
    let status: 200 | 206 = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("Range") ?? "");
    if (range && size > 0 && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(Number(range[2]), size - 1);
      } else {
        start = Math.max(0, size - Number(range[2]));
      }
      if (start > end || start >= size) {
        return c.body(null, 416, { ...headers, "Content-Range": `bytes */${size}` });
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    headers["Content-Length"] = String(size === 0 ? 0 : end - start + 1);
    if (c.req.method === "HEAD" || size === 0) return c.body(null, status, headers);
    const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
    return c.body(stream, status, headers);
  }
}

// ---------------------------------------------------------------- pages of one share

class ShareView {
  constructor(
    private readonly vault: VaultMirror,
    private readonly snap: Snapshot,
    private readonly share: Share,
    private readonly access: Access,
    private readonly base: string
  ) {}

  pageUrl = (p: string) => this.base + p.split("/").map(encodeURIComponent).join("/");
  rawUrl = (p: string) => `${this.pageUrl(p)}?raw=1`;
  private downloadUrl = (p: string) => `${this.rawUrl(p)}&download=1`;

  private html(c: Context, title: string, crumbs: Crumb[], body: string, current: string, actions = this.noActions) {
    return c.body(
      page({
        siteName: this.snap.siteName,
        shareName: this.share.name,
        homeHref: this.base,
        title,
        crumbs: [{ name: this.share.name, href: this.base }, ...crumbs],
        actions,
        tree: this.tree(current),
        body
      }),
      200,
      PAGE_HEADERS
    );
  }

  private noActions: { label: string; href: string }[] = [];

  /** Share root: its items (or straight to the only one). */
  landing(c: Context): Response {
    const roots = this.roots();
    if (roots.length === 1) return c.redirect(this.pageUrl(roots[0]!), 302);
    const body = roots.length === 0 ? '<p class="empty">Nothing here yet.</p>' : this.listing(roots);
    return this.html(c, this.share.name, [], body, "");
  }

  /** Shared paths that exist in the served commit. */
  private roots(): string[] {
    return this.share.paths.filter((p) => this.access.listed.has(p) || this.snap.folders.has(p)).sort(byName);
  }

  folderPage(c: Context, folder: string): Response {
    const children = new Set<string>();
    for (const f of this.access.listed) {
      if (!f.startsWith(`${folder}/`)) continue;
      const next = f.slice(folder.length + 1).split("/")[0]!;
      children.add(`${folder}/${next}`);
    }
    const name = folder.slice(folder.lastIndexOf("/") + 1);
    const folderNote = [`${folder}/index.md`, `${folder}/${name}.md`].find((p) => this.access.listed.has(p));
    let body = "";
    if (folderNote) {
      body += `<div class="folder-note">${renderNote(readText(this.vault, folderNote) ?? "", folderNote, this.noteContext())}</div>`;
    }
    body += this.listing([...children].sort(byName));
    return this.html(c, name, this.crumbs(folder), body, folder);
  }

  filePage(c: Context, file: string): Response {
    const name = file.slice(file.lastIndexOf("/") + 1);
    const raw = esc(this.rawUrl(file));
    let body: string;
    switch (fileKind(file)) {
      case "markdown": {
        const text = readText(this.vault, file) ?? "";
        body = `<h1>${esc(name.replace(/\.md$/i, ""))}</h1>${renderNote(text, file, this.noteContext())}`;
        break;
      }
      case "image":
        body = `<img class="viewer-image" src="${raw}" alt="${esc(name)}">`;
        break;
      case "pdf":
        body = `<iframe class="viewer-pdf" src="${raw}" title="${esc(name)}"></iframe>`;
        break;
      case "video":
        body = `<video src="${raw}" controls preload="metadata" style="width:100%"></video>`;
        break;
      case "audio":
        body = `<audio src="${raw}" controls preload="metadata"></audio>`;
        break;
      case "text": {
        const size = fileSize(this.vault, file);
        const text = size <= MAX_TEXT_BYTES ? readText(this.vault, file) : null;
        body = text === null ? this.fileCard(file) : `<pre><code>${esc(text)}</code></pre>`;
        break;
      }
      default:
        body = this.fileCard(file);
    }
    const actions = [{ label: "Download", href: this.downloadUrl(file) }];
    return this.html(c, name, this.crumbs(file), body, file, actions);
  }

  private fileCard(file: string): string {
    const name = file.slice(file.lastIndexOf("/") + 1);
    return `<div class="file-card"><strong>${esc(name)}</strong><br>${formatSize(fileSize(this.vault, file))}
<p><a class="button" href="${esc(this.downloadUrl(file))}">Download</a></p></div>`;
  }

  /** A folder's (or the share's) items: a picture grid when most are pictures, else a list. */
  private listing(items: string[]): string {
    const files = items.filter((p) => this.access.listed.has(p));
    const images = files.filter((p) => fileKind(p) === "image");
    if (images.length >= 4 && images.length >= items.length * 0.6) {
      const cells = items.map((p) => {
        const name = esc(p.slice(p.lastIndexOf("/") + 1));
        const thumb = fileKind(p) === "image" ? `<img src="${esc(this.rawUrl(p))}" alt="" loading="lazy">` : "📁 ";
        return `<a href="${esc(this.pageUrl(p))}">${thumb}${name}</a>`;
      });
      return `<div class="grid">${cells.join("")}</div>`;
    }
    const rows = items.map((p) => {
      const isFolder = !this.access.listed.has(p);
      const name = p.slice(p.lastIndexOf("/") + 1);
      const icon = isFolder ? "📁" : fileKind(p) === "image" ? "🖼️" : "📄";
      const size = isFolder ? "" : formatSize(fileSize(this.vault, p));
      const shown = isFolder ? name : name.replace(/\.md$/i, "");
      return `<tr><td>${icon} <a href="${esc(this.pageUrl(p))}">${esc(shown)}</a></td><td class="size">${size}</td></tr>`;
    });
    return `<table class="listing">${rows.join("")}</table>`;
  }

  /** From the shared item down to `p` (what's above the shared item stays private). */
  private crumbs(p: string): Crumb[] {
    const root = coveringPath(this.share, p) ?? p;
    const parent = root.includes("/") ? root.slice(0, root.lastIndexOf("/") + 1) : "";
    const parts = p.slice(parent.length).split("/");
    return parts.map((name, i) => {
      const full = parent + parts.slice(0, i + 1).join("/");
      return i === parts.length - 1 ? { name } : { name, href: this.pageUrl(full) };
    });
  }

  /** Sidebar: the share's files as a tree, when there's more than one. */
  private tree(current: string): TreeNode[] | null {
    if (this.access.listed.size <= 1) return null;
    let budget = MAX_TREE_FILES;
    const build = (p: string): TreeNode | null => {
      if (budget-- <= 0) return null;
      const name = p.slice(p.lastIndexOf("/") + 1);
      if (this.access.listed.has(p)) {
        return { name: name.replace(/\.md$/i, ""), href: this.pageUrl(p), current: p === current };
      }
      const kids = new Set<string>();
      for (const f of this.access.listed) {
        if (f.startsWith(`${p}/`)) kids.add(`${p}/${f.slice(p.length + 1).split("/")[0]!}`);
      }
      const children = [...kids]
        .sort(byName)
        .map(build)
        .filter((n): n is TreeNode => n !== null);
      return { name, href: this.pageUrl(p), current: p === current, children };
    };
    return this.roots()
      .map(build)
      .filter((n): n is TreeNode => n !== null);
  }

  private noteContext() {
    const { snap, access, vault } = this;
    return {
      linkTo: (target: string, from: string) => {
        const hit = resolveLink(target, from, snap.files);
        return hit && access.listed.has(hit) ? hit : null;
      },
      embed: (target: string, from: string) => {
        const hit = resolveLink(target, from, snap.files);
        return hit && access.reachable.has(hit) ? hit : null;
      },
      pageUrl: this.pageUrl,
      rawUrl: this.rawUrl,
      readText: (p: string) => (access.reachable.has(p) ? readText(vault, p) : null),
      galleryImages: (target: string, from: string, subfolders: boolean) =>
        galleryFiles(snap, target, from, subfolders).filter((p) => access.reachable.has(p))
    };
  }
}

// ---------------------------------------------------------------- helpers

/** Size of a regular file, null for anything else (a symlink committed to the vault could point anywhere). */
function regularFileSize(file: string): number | null {
  try {
    const st = fs.lstatSync(file);
    return st.isFile() ? st.size : null;
  } catch {
    return null;
  }
}

function readText(vault: VaultMirror, p: string): string | null {
  const file = path.join(vault.dir, p);
  if (regularFileSize(file) === null) return null;
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

function fileSize(vault: VaultMirror, p: string): number {
  return regularFileSize(path.join(vault.dir, p)) ?? 0;
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** Odd Share's committed settings in the vault: the site name in the header. */
function readSiteName(vault: VaultMirror): string {
  try {
    const data = JSON.parse(readText(vault, ".obsidian/plugins/odd-share/data.json") ?? "{}") as { siteName?: unknown };
    if (typeof data.siteName === "string" && data.siteName.trim()) return data.siteName.trim().slice(0, 80);
  } catch {
    // no settings yet
  }
  return vault.config.name;
}

/** Everything a note embeds, resolved to vault paths (cached per commit). */
function embedsOf(vault: VaultMirror, snap: Snapshot, p: string): string[] {
  if (fileKind(p) !== "markdown") return [];
  let out = snap.embeds.get(p);
  if (!out) {
    const text = readText(vault, p) ?? "";
    const { embeds, gallery } = noteEmbeds(text);
    out = [
      ...embeds.map((t) => resolveLink(t, p, snap.files)).filter((x): x is string => x !== null),
      ...gallery.flatMap((t) => galleryFiles(snap, t, p, true))
    ];
    snap.embeds.set(p, out);
  }
  return out;
}

/** Pictures of a ```gallery line: a picture, or a folder's pictures (+ subfolders). */
function galleryFiles(snap: Snapshot, target: string, from: string, subfolders: boolean): string[] {
  const file = resolveLink(target, from, snap.files);
  if (file) return fileKind(file) === "image" ? [file] : [];
  const dir = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
  const clean = target.replace(/^\/+|\/+$/g, "");
  const folder = [dir ? `${dir}/${clean}` : clean, clean].find((f) => snap.folders.has(f));
  if (!folder) return [];
  const out: string[] = [];
  for (const f of snap.files) {
    if (!pathCovers(folder, f) || fileKind(f) !== "image") continue;
    if (!subfolders && f.slice(folder.length + 1).includes("/")) continue;
    out.push(f);
  }
  return out.sort(byName);
}
