import type { RepoState } from "./git/repo";

/** What a single file looks like from the user's point of view. */
export type FileSyncState = "conflicted" | "new" | "changed" | "unpushed" | "incoming" | "synced";

export function fileSyncState(state: RepoState | null, path: string): FileSyncState | null {
  if (!state) return null;
  if (state.conflicts?.includes(path)) return "conflicted";
  const change = state.changes.find((c) => c.path === path);
  if (change) {
    if (change.kind === "conflicted") return "conflicted";
    if (change.kind === "untracked" || change.kind === "added") return "new";
    return "changed";
  }
  if (state.unpushed.includes(path)) return "unpushed";
  if (state.incoming.includes(path)) return "incoming";
  return "synced";
}

export const FILE_STATE_LABEL: Record<FileSyncState, string> = {
  conflicted: "! Conflict",
  new: "● New, not synced",
  changed: "● Not synced",
  unpushed: "↑ Not pushed yet",
  incoming: "↓ Teammate changes to get",
  synced: "✓ Synced"
};

/**
 * Files the user still has to sync: uncommitted (not deleted) + committed but unpushed, and
 * files waiting for a choice in conflict mode.
 */
export function localUnsynced(state: RepoState): Map<string, FileSyncState> {
  const out = new Map<string, FileSyncState>();
  for (const p of state.unpushed) out.set(p, fileSyncState(state, p)!);
  for (const c of state.changes) {
    if (c.kind === "deleted") continue;
    out.set(c.path, fileSyncState(state, c.path)!);
  }
  for (const p of state.conflicts ?? []) out.set(p, "conflicted");
  return out;
}
