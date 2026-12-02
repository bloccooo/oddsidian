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

/** Hidden vault/setup files: anything with a path segment starting with "." (.obsidian, .gitignore…). */
export function isSettingsPath(path: string): boolean {
  return path.split("/").some((part) => part.startsWith("."));
}

const SETTINGS_LABELS: Record<string, string> = {
  ".obsidian/app.json": "Editor, links & files settings",
  ".obsidian/core-plugins.json": "Core plugins on/off",
  ".obsidian/community-plugins.json": "Enabled plugins",
  ".obsidian/team-plugins.json": "Team plugin versions",
  ".obsidian/appearance.json": "Appearance",
  ".obsidian/hotkeys.json": "Hotkeys",
  ".gitignore": "Git ignore rules",
  ".gitattributes": "Git LFS rules"
};

/** Comment threads of odd-comments: one file per conversation in `.comments/` (resolved: `archive/`). */
export function isCommentPath(path: string): boolean {
  return path.startsWith(".comments/");
}

/** Team profiles of odd-identity: one file per person in `.people/`. */
export function isProfilePath(path: string): boolean {
  return path.startsWith(".people/");
}

/** Shares of odd-share: one file per shared bundle in `.shares/`. */
export function isSharePath(path: string): boolean {
  return path.startsWith(".shares/");
}

/** Human name for a hidden settings file, or null to just show the path. */
export function settingsLabel(path: string): string | null {
  if (SETTINGS_LABELS[path]) return SETTINGS_LABELS[path];
  if (path.startsWith(".comments/archive/")) return "Resolved comment";
  if (isCommentPath(path)) return "Comment";
  if (isProfilePath(path)) return "Team profile";
  if (isSharePath(path)) return "Share";
  const plugin = /^\.obsidian\/plugins\/([^/]+)\/data\.json$/.exec(path);
  if (plugin) return `Plugin settings: ${plugin[1]}`;
  const snippet = /^\.obsidian\/snippets\/(.+)\.css$/.exec(path);
  if (snippet) return `CSS snippet: ${snippet[1]}`;
  return null;
}
