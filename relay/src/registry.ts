import { type PluginFile, type Registry, isValidPluginId, isValidVersion } from "@oddsidian/shared";
import fs from "node:fs/promises";
import path from "node:path";
import type { GitHubReleases } from "./github";

/**
 * Plugin registry: `registry.json` from GitHub (re-read at most every `ttlMs`), and the release
 * files, cached on disk forever (a published version never changes).
 */
export class PluginRegistry {
  private current: Registry | null = null;
  private fetchedAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly gh: GitHubReleases,
    private readonly cacheDir: string,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now
  ) {}

  /** `force`: re-read now unless it was read in the last 10 s (an unknown version was asked for). */
  private async refresh(force = false): Promise<void> {
    const fresh = this.now() - this.fetchedAt < (force ? 10_000 : this.ttlMs);
    if (fresh && this.current) return;
    this.inflight ??= (async () => {
      try {
        this.current = await this.gh.registry();
        this.fetchedAt = this.now();
      } catch (e) {
        // Keep serving the last good one when GitHub is unreachable.
        if (!this.current) throw e;
        console.warn(`relay: couldn't re-read registry.json, keeping the previous one: ${String(e)}`);
      } finally {
        this.inflight = null;
      }
    })();
    await this.inflight;
  }

  async registry(): Promise<Registry> {
    await this.refresh();
    return this.current!;
  }

  private async has(id: string, version: string): Promise<boolean> {
    await this.refresh();
    if (this.current?.plugins[id]?.versions.includes(version)) return true;
    await this.refresh(true);
    return this.current?.plugins[id]?.versions.includes(version) ?? false;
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
    if (!(await this.has(id, version))) return null;
    const data = await this.gh.download(id, version, file);
    if (!data) return null;
    await fs.mkdir(path.dirname(cached), { recursive: true });
    const tmp = `${cached}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, cached);
    return data;
  }
}
