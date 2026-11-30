// Shares ("Odd Share" + the relay's share site). Pure (tested): no Obsidian imports.
// Design: SHARE-SITE.md §2.
//
// One file per share, `.shares/<slug>.json`, synced with git like everything else. A share is
// a named bundle of vault paths (files or folders) with one secret link:
// `<relay>/<vault>/s/<slug>-<token>/`. The relay only ever shows what's pushed to `main`.

import { resolveLink } from "./links";

export const SHARES_DIR = ".shares";

export const SHARE_SLUG_PATTERN = "[a-z0-9][a-z0-9-]{0,59}";
const SLUG_RE = new RegExp(`^${SHARE_SLUG_PATTERN}$`);
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
export const SHARE_TOKEN_LENGTH = 16;
const TOKEN_RE = new RegExp(`^[${BASE32}]{${SHARE_TOKEN_LENGTH}}$`);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type ShareAccess = "link";

export interface Share {
  /** File name without `.json`; fixed at creation so the link survives renaming the share. */
  slug: string;
  name: string;
  /** 16 lowercase base32 characters (80 bits). A new token = a new link. */
  token: string;
  access: ShareAccess;
  /** Vault paths of shared files and folders (folders are recursive and live). */
  paths: string[];
  /** Last day the link works (`YYYY-MM-DD`, inclusive), or null. */
  expires: string | null;
  /** Odd Identity id of who created it ("" if unknown). */
  createdBy: string;
  createdAt: string;
}

export function sharePath(slug: string): string {
  return `${SHARES_DIR}/${slug}.json`;
}

/** `.shares/press-kit.json` → `press-kit`; anything else → null. */
export function parseSharePath(path: string): string | null {
  const m = new RegExp(`^${SHARES_DIR}/(${SHARE_SLUG_PATTERN})\\.json$`).exec(path);
  return m ? m[1]! : null;
}

export function isValidShareSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

export function isValidShareToken(token: string): boolean {
  return TOKEN_RE.test(token);
}

/** A random share token from a cryptographic source (Web Crypto: browser, Electron and Node). */
export function newShareToken(randomBytes: (n: number) => Uint8Array = cryptoBytes): string {
  const bytes = randomBytes(SHARE_TOKEN_LENGTH);
  let out = "";
  // 32 divides 256, so `% 32` is unbiased.
  for (let i = 0; i < SHARE_TOKEN_LENGTH; i++) out += BASE32[bytes[i]! % 32];
  return out;
}

function cryptoBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/** A readable slug for a new share that isn't taken yet: `Press kit` → `press-kit`, `press-kit-2`… */
export function newShareSlug(name: string, taken: (slug: string) => boolean): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "") || "share";
  if (!taken(base)) return base;
  for (let i = 2; ; i++) {
    const slug = `${base}-${i}`;
    if (!taken(slug)) return slug;
  }
}

/** Vault path without leading/trailing slashes; "" for the vault root. */
export function normalizeVaultPath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

/** Dot-files and anything inside a dot-folder are never shared (`.obsidian`, `.comments`…). */
export function isHiddenPath(path: string): boolean {
  return normalizeVaultPath(path)
    .split("/")
    .some((part) => part.startsWith("."));
}

/** Whether `path` is `shared` itself or inside it (when `shared` is a folder). */
export function pathCovers(shared: string, path: string): boolean {
  return path === shared || path.startsWith(`${shared}/`);
}

/** Reads a share file; null if it isn't one. Unknown or broken fields fall back to safe values. */
export function parseShare(text: string, slug: string): Share | null {
  if (!isValidShareSlug(slug)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.token !== "string" || !isValidShareToken(r.token)) return null;
  const paths = Array.isArray(r.paths)
    ? r.paths
        .filter((p): p is string => typeof p === "string")
        .map(normalizeVaultPath)
        .filter((p) => p && !isHiddenPath(p))
    : [];
  return {
    slug,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : slug,
    token: r.token,
    access: "link",
    paths: [...new Set(paths)],
    expires: typeof r.expires === "string" && DATE_RE.test(r.expires) ? r.expires : null,
    createdBy: typeof r.createdBy === "string" ? r.createdBy : "",
    createdAt: typeof r.createdAt === "string" ? r.createdAt : ""
  };
}

/** Stable key order, so git diffs stay readable. The slug is the file name, not stored. */
export function serializeShare(s: Share): string {
  const out: Record<string, unknown> = {
    name: s.name.trim() || s.slug,
    token: s.token,
    access: s.access,
    paths: s.paths,
    expires: s.expires,
    createdBy: s.createdBy,
    createdAt: s.createdAt
  };
  if (out.expires === null) delete out.expires;
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** The part of the link after `/s/`: `press-kit-x8f2k9q4m7c3h6wz`. */
export function shareLinkId(s: Pick<Share, "slug" | "token">): string {
  return `${s.slug}-${s.token}`;
}

/** Inverse of shareLinkId; null if it can't be one. */
export function parseShareLinkId(id: string): { slug: string; token: string } | null {
  const i = id.length - SHARE_TOKEN_LENGTH - 1;
  if (i < 1 || id[i] !== "-") return null;
  const slug = id.slice(0, i);
  const token = id.slice(i + 1);
  return isValidShareSlug(slug) && isValidShareToken(token) ? { slug, token } : null;
}

/** The public link of a share. */
export function shareUrl(relayUrl: string, vault: string, s: Pick<Share, "slug" | "token">): string {
  return `${relayUrl.replace(/\/+$/, "")}/${encodeURIComponent(vault)}/s/${shareLinkId(s)}/`;
}

/** `YYYY-MM-DD` of a date in local time. */
export function isoDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Expired when `expires` is before `today` (both `YYYY-MM-DD`; the last day still works). */
export function isShareExpired(s: Pick<Share, "expires">, today: string): boolean {
  return s.expires !== null && s.expires < today;
}

/** The shared path (of this share) that covers `path`, or null. */
export function coveringPath(s: Pick<Share, "paths">, path: string): string | null {
  if (isHiddenPath(path)) return null;
  return s.paths.find((p) => pathCovers(p, path)) ?? null;
}

/**
 * New `paths` after a file or folder moved from `from` to `to`, or null when nothing changed.
 * Paths inside a moved folder follow it.
 */
export function renameInPaths(paths: readonly string[], from: string, to: string): string[] | null {
  let changed = false;
  const out = paths.map((p) => {
    if (!pathCovers(from, p)) return p;
    changed = true;
    return to + p.slice(from.length);
  });
  return changed ? [...new Set(out)] : null;
}

/** Adds a path; drops paths it now covers (a file inside a newly shared folder). */
export function addPath(paths: readonly string[], path: string): string[] {
  const p = normalizeVaultPath(path);
  if (!p || paths.some((q) => pathCovers(q, p))) return [...paths];
  return [...paths.filter((q) => !pathCovers(p, q)), p];
}

// ------------------------------------------------------------------ reachability (relay)

/** Files listed by a share: shared files + everything inside shared folders, dot-paths removed. */
export function listedFiles(s: Pick<Share, "paths">, files: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const f of files) if (coveringPath(s, f)) out.add(f);
  return out;
}

/**
 * Everything a share link may show: the listed files, plus what they embed (images, PDFs,
 * transcluded notes…), recursively. Embedded files are shown only through the embedding page.
 * `embedsOf(path)` returns the raw embed targets of a file (`![[x]]`, `![](x)`), resolved here.
 */
export function reachableFiles(
  listed: ReadonlySet<string>,
  files: ReadonlySet<string>,
  embedsOf: (path: string) => string[]
): Set<string> {
  const out = new Set(listed);
  const queue = [...listed];
  while (queue.length) {
    const from = queue.pop()!;
    for (const target of embedsOf(from)) {
      const hit = resolveLink(target, from, files);
      if (hit && !out.has(hit) && !isHiddenPath(hit)) {
        out.add(hit);
        queue.push(hit);
      }
    }
  }
  return out;
}
