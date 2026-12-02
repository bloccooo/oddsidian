import { type PluginFile, type Registry, githubAssetUrl, githubRegistryUrl, parseRegistry } from "@oddsidian/shared";

/**
 * The plugin releases of the (public) monorepo, read without GitHub's API:
 * - what exists: `registry.json` on the fixed `registry` release, written by CI on every push to
 *   main (GitHub's own release list can lag for hours, so it isn't used);
 * - the files: each release's fixed download address.
 */
export class GitHubReleases {
  constructor(
    private readonly repo: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  private get(url: string): Promise<Response> {
    // fetch follows the redirect to GitHub's file storage.
    return this.fetchImpl(url, { headers: { "User-Agent": "oddsidian-relay" } });
  }

  async registry(): Promise<Registry> {
    const res = await this.get(githubRegistryUrl(this.repo));
    if (!res.ok) throw new Error(`registry.json: GitHub answered ${res.status}`);
    return parseRegistry(await res.json());
  }

  /** A release file, or null if that release has no such file. */
  async download(id: string, version: string, file: PluginFile): Promise<Buffer | null> {
    const res = await this.get(githubAssetUrl(id, version, file, this.repo));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub ${id} ${version} ${file}: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}
