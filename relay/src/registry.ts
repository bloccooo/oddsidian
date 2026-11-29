import {
  type PluginFile,
  REQUIRED_PLUGIN_FILES,
  type Registry,
  compareVersions,
  isValidPluginId,
  isValidVersion,
  parseReleaseTag,
  releaseTag
} from "@oddsidian/shared";
import fs from "node:fs/promises";
import path from "node:path";
import type { GitHubReleases, Release } from "./github";

/**
 * Plugin registry backed by GitHub releases tagged `<id>-<version>`.
 * Release files are immutable, so they're cached on disk forever.
 */
export class PluginRegistry {
  private releases: Map<string, Release> = new Map();
  private fetchedAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly gh: GitHubReleases,
    private readonly cacheDir: string,
    private readonly ttlMs: number
  ) {}

  private async refresh(force = false): Promise<void> {
    const fresh = Date.now() - this.fetchedAt < (force ? 10_000 : this.ttlMs);
    if (fresh && this.fetchedAt) return;
    this.inflight ??= (async () => {
      try {
        const list = await this.gh.list();
        const usable = list.filter(
          (r) =>
            !r.draft && parseReleaseTag(r.tag) && REQUIRED_PLUGIN_FILES.every((f) => r.assets.some((a) => a.name === f))
        );
        this.releases = new Map(usable.map((r) => [r.tag, r]));
        this.fetchedAt = Date.now();
      } finally {
        this.inflight = null;
      }
    })();
    await this.inflight;
  }

  async registry(): Promise<Registry> {
    await this.refresh();
    const versions = new Map<string, string[]>();
    for (const tag of this.releases.keys()) {
      const { id, version } = parseReleaseTag(tag)!;
      versions.set(id, [...(versions.get(id) ?? []), version]);
    }
    const plugins: Registry["plugins"] = {};
    for (const [id, list] of [...versions].sort(([a], [b]) => a.localeCompare(b))) {
      list.sort((a, b) => compareVersions(b, a));
      plugins[id] = { id, versions: list, latest: list[0]! };
    }
    return { plugins };
  }

  /** Returns the file contents, or null if that plugin version/file doesn't exist. */
  async file(id: string, version: string, file: PluginFile): Promise<Buffer | null> {
    if (!isValidPluginId(id) || !isValidVersion(version)) return null;
    const cached = path.join(this.cacheDir, id, version, file);
    try {
      return await fs.readFile(cached);
    } catch {
      // not cached yet
    }
    const tag = releaseTag(id, version);
    if (!this.releases.has(tag)) await this.refresh(true);
    const asset = this.releases.get(tag)?.assets.find((a) => a.name === file);
    if (!asset) return null;
    const data = await this.gh.download(asset);
    await fs.mkdir(path.dirname(cached), { recursive: true });
    const tmp = `${cached}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, cached);
    return data;
  }
}
