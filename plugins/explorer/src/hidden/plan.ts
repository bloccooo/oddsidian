// Decides which hidden (dot) files to show in the file list. Pure (tested).

export interface DiskEntry {
  path: string;
  type: "file" | "folder";
  mtime: number;
  ctime: number;
  size: number;
}

/**
 * Default "never show" list. `.git` and `.obsidian` themselves are shown, but not the
 * parts that are huge (git's object database, LFS files) or rewritten every few seconds
 * (the window layout), which would only add noise and slow Obsidian down.
 */
export const DEFAULT_HIDDEN_PATTERNS = [
  ".git/objects",
  ".git/lfs",
  ".obsidian/workspace.json",
  ".obsidian/workspace-mobile.json",
  ".trash",
  ".DS_Store",
  "._*",
  ".Spotlight-V100",
  ".fseventsd",
  "node_modules"
];

/** A path is hidden if it has a segment starting with "." (that's Obsidian's rule). */
export function isDotPath(path: string): boolean {
  return path.split("/").some((seg) => seg.startsWith("."));
}

function segmentMatcher(pattern: string): (seg: string) => boolean {
  if (!pattern.includes("*")) return (seg) => seg === pattern;
  const re = new RegExp(`^${pattern.split("*").map(escapeRegex).join(".*")}$`);
  return (seg) => re.test(seg);
}

function escapeRegex(s: string): string {
  return s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Builds the "never show" test. Patterns without "/" match any file or folder name
 * (`.DS_Store`, `*.tmp`); patterns with "/" match a vault path and everything under it.
 */
export function excluder(patterns: string[]): (path: string) => boolean {
  const names: ((seg: string) => boolean)[] = [];
  const prefixes: string[] = [];
  for (const raw of patterns) {
    const p = raw.trim().replace(/^\/+|\/+$/g, "");
    if (!p) continue;
    if (p.includes("/")) prefixes.push(p);
    else names.push(segmentMatcher(p));
  }
  return (path) =>
    prefixes.some((pre) => path === pre || path.startsWith(`${pre}/`)) ||
    path.split("/").some((seg) => names.some((m) => m(seg)));
}

export function parsePatterns(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ];
}

export interface VaultSide {
  /** What the vault currently has at a path. */
  get(path: string): { type: "file" | "folder"; mtime: number; size: number } | null;
}

export interface Plan {
  /** Parents before children. */
  add: DiskEntry[];
  /** Children before parents. */
  remove: { path: string; type: "file" | "folder" }[];
  modify: DiskEntry[];
  /** The complete set we're now responsible for. */
  revealed: Set<string>;
}

/**
 * Compares what's on disk with what the vault shows.
 * `revealed` = paths we added earlier (so we only ever remove our own entries).
 */
export function planReveal(found: DiskEntry[], revealed: Set<string>, vault: VaultSide): Plan {
  const plan: Plan = { add: [], remove: [], modify: [], revealed: new Set() };
  const onDisk = new Set(found.map((e) => e.path));
  for (const entry of found) {
    plan.revealed.add(entry.path);
    const existing = vault.get(entry.path);
    if (!existing) plan.add.push(entry);
    else if (entry.type === "file" && (existing.mtime !== entry.mtime || existing.size !== entry.size)) {
      plan.modify.push(entry);
    }
  }
  for (const path of revealed) {
    if (onDisk.has(path)) continue;
    const existing = vault.get(path);
    if (existing) plan.remove.push({ path, type: existing.type });
  }
  plan.add.sort((a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path));
  plan.remove.sort((a, b) => depth(b.path) - depth(a.path));
  return plan;
}

/** Everything we revealed, children first, for hiding again. */
export function planHide(revealed: Set<string>, vault: VaultSide): { path: string; type: "file" | "folder" }[] {
  const out: { path: string; type: "file" | "folder" }[] = [];
  for (const path of revealed) {
    const existing = vault.get(path);
    if (existing) out.push({ path, type: existing.type });
  }
  return out.sort((a, b) => depth(b.path) - depth(a.path));
}

/** The revealed paths at `path` or inside it: what to drop from the file list once it's deleted. */
export function revealedWithin(revealed: Set<string>, path: string): Set<string> {
  return new Set([...revealed].filter((p) => p === path || p.startsWith(`${path}/`)));
}

function depth(path: string): number {
  return path.split("/").length;
}

/**
 * The hidden folder holding the most of `entries` ("Art/.cache", ".venv"), to suggest adding it
 * to "Never show" when there are too many hidden files. Null if no folder holds more than one.
 */
export function biggestHiddenFolder(entries: DiskEntry[]): string | null {
  const counts = new Map<string, number>();
  for (const e of entries) {
    const parts = e.path.split("/");
    const dot = parts.findIndex((p) => p.startsWith("."));
    if (dot < 0 || dot === parts.length - 1) continue; // not inside a hidden folder
    const folder = parts.slice(0, dot + 1).join("/");
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  let best: string | null = null;
  let most = 1;
  for (const [folder, n] of counts) {
    if (n > most) [best, most] = [folder, n];
  }
  return best;
}
