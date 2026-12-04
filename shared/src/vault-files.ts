// The special files and folders of a team vault, and their plain-language names (Odd Git Sync's
// change list, Odd Activity's timeline). Pure (tested): no Obsidian imports.
//
// Paths are relative to the vault root, as git sees them. `.obsidian` is Obsidian's default
// config folder; code that reads or writes it through Obsidian uses `app.vault.configDir`.

import { LOCKFILE_NAME, MANAGER_PLUGIN_ID } from "./lockfile";
import { PEOPLE_DIR } from "./people";
import { SHARES_DIR, isHiddenPath } from "./shares";

export const CONFIG_DIR = ".obsidian";
/** Odd Comments: one file per open thread. */
export const COMMENTS_DIR = ".comments";
/** Odd Comments: resolved threads. */
export const COMMENTS_ARCHIVE_DIR = `${COMMENTS_DIR}/archive`;

/** The team plugin versions (Odd Manager's lock file). */
export const LOCK_PATH = `${CONFIG_DIR}/${LOCKFILE_NAME}`;
/** Odd Manager itself is committed in the vault: its manifest says which version everyone runs. */
export const MANAGER_MANIFEST = `${CONFIG_DIR}/plugins/${MANAGER_PLUGIN_ID}/manifest.json`;

const inDir = (dir: string) => (path: string) => path.startsWith(`${dir}/`);
export const isCommentPath = inDir(COMMENTS_DIR);
export const isProfilePath = inDir(PEOPLE_DIR);
export const isSharePath = inDir(SHARES_DIR);

/** Hidden vault/setup files: anything with a path segment starting with "." (.obsidian, .gitignore…). */
export const isSettingsPath = isHiddenPath;

/** "odd-table" → "Odd Table". */
export function pluginName(id: string): string {
  return id
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

const LABELS: Record<string, string> = {
  [`${CONFIG_DIR}/app.json`]: "Editor, links & files",
  [`${CONFIG_DIR}/core-plugins.json`]: "Core plugins on/off",
  [`${CONFIG_DIR}/community-plugins.json`]: "Enabled plugins",
  [LOCK_PATH]: "Team plugin versions",
  [`${CONFIG_DIR}/appearance.json`]: "Appearance",
  [`${CONFIG_DIR}/hotkeys.json`]: "Hotkeys",
  [`${CONFIG_DIR}/graph.json`]: "Graph view",
  ".gitignore": "Files git ignores",
  ".gitattributes": "Big file (LFS) rules"
};

const PLUGIN_DATA_RE = new RegExp(`^${CONFIG_DIR}/plugins/([^/]+)/data\\.json$`);
const SNIPPET_RE = new RegExp(`^${CONFIG_DIR}/snippets/(.+)\\.css$`);
const CORE_RE = new RegExp(`^${CONFIG_DIR}/([^/]+)\\.json$`);

/**
 * Plain-language name of a hidden vault file, e.g. "Odd Table settings", "Editor, links & files",
 * "Comment"; null when there's none (show the path).
 */
export function settingsLabel(path: string): string | null {
  const known = LABELS[path];
  if (known) return known;
  if (path.startsWith(`${COMMENTS_ARCHIVE_DIR}/`)) return "Resolved comment";
  if (isCommentPath(path)) return "Comment";
  if (isProfilePath(path)) return "Team profile";
  if (isSharePath(path)) return "Share";
  const plugin = PLUGIN_DATA_RE.exec(path);
  if (plugin) return `${pluginName(plugin[1]!)} settings`;
  const snippet = SNIPPET_RE.exec(path);
  if (snippet) return `Style snippet “${snippet[1]}”`;
  const core = CORE_RE.exec(path);
  if (core) {
    const name = core[1]!.replace(/[-_]/g, " ");
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} settings`;
  }
  return null;
}
