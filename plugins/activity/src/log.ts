// Reading git history: `git log` output → commits, which paths matter, lock-file diffs.
// Pure (tested): no Obsidian imports.

import {
  CONFIG_DIR,
  LOCK_PATH,
  MANAGER_MANIFEST,
  MANAGER_PLUGIN_ID,
  isHiddenPath,
  pluginName
} from "@oddsidian/shared";

/** What happened to one path in one commit (copies count as added, type changes as edits). */
export interface FileChange {
  status: "A" | "M" | "D" | "R";
  path: string;
  /** Old path, for renames. */
  from?: string;
}

export interface Commit {
  hash: string;
  /** Author date, ms since epoch (when the work was done, even if pushed later). */
  at: number;
  email: string;
  name: string;
  subject: string;
  files: FileChange[];
}

/** `--format` for `git log -z --name-status -M`, read back by `parseLog`. */
export const LOG_FORMAT = "%x1e%H%x1f%at%x1f%ae%x1f%an%x1f%s";

export function logArgs(range: string[]): string[] {
  return ["log", "-z", "--name-status", "-M", "--no-color", `--format=${LOG_FORMAT}`, ...range];
}

/**
 * Parses `git log -z --name-status -M --format=LOG_FORMAT`. Each commit is `\x1e` + header
 * fields split by `\x1f`, a NUL, a newline, then NUL-separated `status, path[, new path]`.
 * Merge commits (no file list) come back with `files: []`.
 */
export function parseLog(out: string): Commit[] {
  const commits: Commit[] = [];
  for (const record of out.split("\x1e")) {
    if (!record.trim()) continue;
    const headEnd = record.indexOf("\0");
    const header = headEnd === -1 ? record : record.slice(0, headEnd);
    const [hash, at, email, name, ...subject] = header.split("\x1f");
    if (!hash || !/^[0-9a-f]{7,64}$/.test(hash)) continue;
    const tokens = headEnd === -1 ? [] : record.slice(headEnd + 1).split("\0");
    const files: FileChange[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const code = tokens[i]!.trim();
      if (!code) continue;
      const letter = code[0]!;
      if (letter === "R" || letter === "C") {
        const from = tokens[++i];
        const to = tokens[++i];
        if (!from || !to) break;
        files.push(letter === "R" ? { status: "R", path: to, from } : { status: "A", path: to });
        continue;
      }
      const path = tokens[++i];
      if (!path) break;
      const status = letter === "A" ? "A" : letter === "D" ? "D" : "M";
      files.push({ status, path });
    }
    commits.push({
      hash,
      at: Number(at) * 1000 || 0,
      email: (email ?? "").trim(),
      name: (name ?? "").trim(),
      subject: subject.join("\x1f"),
      files
    });
  }
  return commits;
}

// ---------------------------------------------------------------- what a path is

/**
 * - `file`: the team's work (pages, pictures…).
 * - `lock`: the team plugin versions. `manager`: Odd Manager itself (committed in the vault).
 * - `settings`: shared Obsidian / plugin settings.
 * - `ignored`: everything else hidden: comments (shown from Odd Comments instead), profiles,
 *   shares, plugin code, trash…
 */
export type PathKind = "file" | "lock" | "manager" | "settings" | "ignored";

export function pathKind(path: string): PathKind {
  if (path === LOCK_PATH) return "lock";
  if (path === MANAGER_MANIFEST) return "manager";
  if (path === ".gitignore" || path === ".gitattributes") return "settings";
  if (path.startsWith(`${CONFIG_DIR}/`)) {
    const rest = path.slice(CONFIG_DIR.length + 1);
    if (/^[^/]+\.json$/.test(rest)) return "settings";
    if (/^snippets\/[^/]+\.css$/.test(rest)) return "settings";
    if (/^plugins\/[^/]+\/data\.json$/.test(rest)) return "settings";
    return "ignored";
  }
  return isHiddenPath(path) ? "ignored" : "file";
}

// ---------------------------------------------------------------- plugin versions

export interface VersionChange {
  /** Plugin id, e.g. "odd-table". */
  id: string;
  /** Missing: the plugin was added. */
  from?: string;
  /** Missing: the plugin was removed. */
  to?: string;
}

function parseVersions(text: string | null): Record<string, string> {
  if (!text) return {};
  try {
    const data = JSON.parse(text) as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(data)) if (typeof v === "string") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** What changed between two versions of the lock file (null: the file didn't exist). */
export function diffLock(before: string | null, after: string | null): VersionChange[] {
  const a = parseVersions(before);
  const b = parseVersions(after);
  const out: VersionChange[] = [];
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (a[id] === b[id]) continue;
    const c: VersionChange = { id };
    if (a[id]) c.from = a[id];
    if (b[id]) c.to = b[id];
    out.push(c);
  }
  return out;
}

/** Odd Manager's version change, from two versions of its manifest.json. */
export function diffManager(before: string | null, after: string | null): VersionChange[] {
  const version = (t: string | null) => {
    try {
      const v = (JSON.parse(t ?? "") as { version?: unknown }).version;
      return typeof v === "string" ? v : undefined;
    } catch {
      return undefined;
    }
  };
  const from = version(before);
  const to = version(after);
  if (from === to) return [];
  const c: VersionChange = { id: MANAGER_PLUGIN_ID };
  if (from) c.from = from;
  if (to) c.to = to;
  return [c];
}

/** "Odd Table 0.3.0 → 0.4.0", "Odd Presence (new)", "Odd Old (removed)". */
export function describeVersionChange(c: VersionChange): string {
  const name = pluginName(c.id);
  if (c.from && c.to) return `${name} ${c.from} → ${c.to}`;
  if (c.to) return `${name} ${c.to} (new)`;
  return `${name} (removed)`;
}
