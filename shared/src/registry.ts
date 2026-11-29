/**
 * Plugin registry served by the relay at `GET /api/registry`.
 * Built from GitHub releases tagged `<plugin-id>-<version>`.
 */
export interface RegistryPlugin {
  id: string;
  /** All published versions, newest first. */
  versions: string[];
  latest: string;
}

export interface Registry {
  plugins: Record<string, RegistryPlugin>;
}

/** Files a plugin release may contain. `styles.css` is optional. */
export const PLUGIN_FILES = ["manifest.json", "main.js", "styles.css"] as const;
export type PluginFile = (typeof PLUGIN_FILES)[number];
export const REQUIRED_PLUGIN_FILES: readonly PluginFile[] = ["manifest.json", "main.js"];

export function isPluginFile(name: string): name is PluginFile {
  return (PLUGIN_FILES as readonly string[]).includes(name);
}

export function releaseTag(id: string, version: string): string {
  return `${id}-${version}`;
}

/** Inverse of releaseTag: `git-sync-1.2.3` -> {id: "git-sync", version: "1.2.3"}. */
export function parseReleaseTag(tag: string): { id: string; version: string } | null {
  const m = /^([a-z0-9][a-z0-9-]*)-(\d+\.\d+\.\d+)$/.exec(tag);
  return m ? { id: m[1]!, version: m[2]! } : null;
}

export const API_PATHS = {
  health: "/health",
  registry: "/api/registry",
  pluginFile: (id: string, version: string, file: PluginFile) =>
    `/api/plugins/${encodeURIComponent(id)}/${encodeURIComponent(version)}/${file}`
} as const;
