// Where did a file go? A thread's file can vanish without a rename event here: renamed outside
// Obsidian, or by a teammate while this thread was being written. Git's history knows: renames
// are read through Odd Git Sync's read-only git. No `obsidian` import, for tests.
import type { GitReadResult } from "@oddsidian/shared";

export type GitRead = (args: string[]) => Promise<GitReadResult>;

/** Renames further back than the oldest lost thread, by this much (a teammate's rename can predate it). */
const LOOKBACK_MS = 30 * 24 * 3600_000;

/** `git log` arguments listing renames since `since` (ms), NUL-separated, newest first. */
export function renameLogArgs(since: number): string[] {
  return [
    "log",
    "-M",
    "--diff-filter=R",
    "--name-status",
    "-z",
    "--format=",
    `--since=${new Date(since).toISOString()}`
  ];
}

/** `[from, to]` pairs from `renameLogArgs` output, oldest first. */
export function parseRenames(out: string): [string, string][] {
  const tokens = out.split("\0");
  const pairs: [string, string][] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!/^R\d*$/.test(tokens[i]!.trim())) continue;
    const from = tokens[i + 1];
    const to = tokens[i + 2];
    if (from && to) pairs.push([from, to]);
    i += 2;
  }
  return pairs.reverse();
}

/** Follows `path` through renames (oldest first) to where it ended up; null if it never moved. */
export function followRenames(path: string, renames: readonly [string, string][]): string | null {
  let current = path;
  for (const [from, to] of renames) if (from === current) current = to;
  return current === path ? null : current;
}

/**
 * New paths for lost files, from git's history: `{ old path → current path }`, only for files
 * that exist now (`exists`). Empty when git can't tell (no Git Sync, not a repo, deleted files).
 */
export async function findRenamed(
  git: GitRead,
  lost: readonly { path: string; created: string }[],
  exists: (path: string) => boolean
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!lost.length) return found;
  const oldest = Math.min(...lost.map((t) => Date.parse(t.created)).filter(Number.isFinite), Date.now());
  const r = await git(renameLogArgs(oldest - LOOKBACK_MS));
  if (r.code !== 0) return found;
  const renames = parseRenames(r.stdout);
  for (const { path } of lost) {
    const next = followRenames(path, renames);
    if (next && exists(next)) found.set(path, next);
  }
  return found;
}
