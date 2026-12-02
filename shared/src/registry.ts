import { compareVersions } from "./semver";

/**
 * Plugin registry: which versions of which plugin are published.
 *
 * CI publishes each plugin version as a GitHub release tagged `<plugin-id>-<version>`, then
 * writes the list of all of them to `registry.json`, attached to the fixed release `registry`
 * (see `.github/workflows/plugins.yaml`, `scripts/build-registry.mjs`). That file is the source of
 * truth: the relay reads it and serves it at `GET /api/registry`; Odd Manager without the relay
 * reads it directly. GitHub's API is never asked what exists (its release list can lag for hours).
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

/** The public monorepo whose GitHub releases hold the plugin builds. */
export const GITHUB_REPO = "bloccooo/oddsidian";

/** Direct download URL of a release file (public repo, no token needed). */
export function githubAssetUrl(id: string, version: string, file: PluginFile, repo = GITHUB_REPO): string {
  return `https://github.com/${repo}/releases/download/${encodeURIComponent(releaseTag(id, version))}/${file}`;
}

/** Builds the registry from usable release tags (`<id>-<version>`); other tags are ignored. */
export function registryFromTags(tags: Iterable<string>): Registry {
  const versions = new Map<string, string[]>();
  for (const tag of tags) {
    const parsed = parseReleaseTag(tag);
    if (!parsed) continue;
    versions.set(parsed.id, [...(versions.get(parsed.id) ?? []), parsed.version]);
  }
  const plugins: Registry["plugins"] = {};
  for (const [id, list] of [...versions].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => compareVersions(b, a));
    plugins[id] = { id, versions: list, latest: list[0]! };
  }
  return { plugins };
}

/** The fixed release (tag) holding `registry.json`. Not a plugin version: `parseReleaseTag` ignores it. */
export const REGISTRY_TAG = "registry";
export const REGISTRY_FILE = "registry.json";

/** Where CI publishes the registry. */
export function githubRegistryUrl(repo = GITHUB_REPO): string {
  return `https://github.com/${repo}/releases/download/${REGISTRY_TAG}/${REGISTRY_FILE}`;
}

/** Reads `registry.json` (or `/api/registry`); throws a readable error when it isn't one. */
export function parseRegistry(raw: unknown): Registry {
  const plugins = (raw as { plugins?: unknown } | null)?.plugins;
  if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) throw new Error("Not a plugin registry");
  const tags: string[] = [];
  for (const [id, p] of Object.entries(plugins as Record<string, unknown>)) {
    const versions = (p as { versions?: unknown } | null)?.versions;
    if (!Array.isArray(versions)) continue;
    for (const v of versions) if (typeof v === "string") tags.push(releaseTag(id, v));
  }
  // Rebuilt from the versions: sorted, validated, `latest` recomputed.
  return registryFromTags(tags);
}
