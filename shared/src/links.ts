// Obsidian-style link resolution without Obsidian (the relay's share site). Pure (tested).

/** `Note#Heading|shown text` → { path: "Note", subpath: "#Heading", alias: "shown text" }. */
export function splitLinkTarget(raw: string): { path: string; subpath: string; alias: string } {
  let rest = raw.trim();
  let alias = "";
  const bar = rest.indexOf("|");
  if (bar !== -1) {
    alias = rest.slice(bar + 1).trim();
    rest = rest.slice(0, bar);
  }
  const hash = rest.indexOf("#");
  const subpath = hash === -1 ? "" : rest.slice(hash);
  const path = (hash === -1 ? rest : rest.slice(0, hash)).trim();
  return { path, subpath, alias };
}

function dirname(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/** Joins and normalises `a/b/../c` → `a/c`; null if it climbs above the vault root. */
function joinPath(base: string, rel: string): string | null {
  const out: string[] = [];
  for (const part of `${base}/${rel}`.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * The vault file a link points to, like Obsidian resolves it, or null. `target` may hold
 * `#heading` / `|alias` (ignored). Tries: the exact path (with or without `.md`), relative to the
 * linking file's folder, then the shortest path ending with the target (case-insensitive last).
 */
export function resolveLink(
  target: string,
  from: string,
  files: readonly string[] | ReadonlySet<string>
): string | null {
  const raw = splitLinkTarget(target).path;
  if (!raw || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null; // empty or a URL
  const linkPath = safeDecode(raw).replace(/^\/+/, "");
  const set: ReadonlySet<string> = files instanceof Set ? files : new Set(files);
  const withMd = (p: string) => [p, `${p}.md`];

  const candidates: string[] = [];
  if (!raw.startsWith("/")) {
    const rel = joinPath(dirname(from), linkPath);
    if (rel !== null) candidates.push(...withMd(rel));
  }
  const abs = joinPath("", linkPath);
  if (abs !== null) candidates.push(...withMd(abs));
  for (const c of candidates) if (set.has(c)) return c;

  if (abs === null || linkPath.startsWith("./") || linkPath.startsWith("../")) return null;
  const pick = (match: (f: string) => boolean): string | null => {
    let best: string | null = null;
    for (const f of files) {
      if (!match(f)) continue;
      if (best === null || f.length < best.length || (f.length === best.length && f < best)) best = f;
    }
    return best;
  };
  const ends = (f: string, p: string) => f === p || f.endsWith(`/${p}`);
  const exact = pick((f) => withMd(abs).some((p) => ends(f, p)));
  if (exact) return exact;
  const lower = withMd(abs.toLowerCase());
  return pick((f) => lower.some((p) => ends(f.toLowerCase(), p)));
}
