export interface ReleaseAsset {
  name: string;
  /** API URL; download it with Accept: application/octet-stream. */
  url: string;
}

export interface Release {
  tag: string;
  draft: boolean;
  assets: ReleaseAsset[];
}

interface GhRelease {
  tag_name: string;
  draft: boolean;
  assets: { name: string; url: string }[];
}

export class GitHubReleases {
  constructor(
    private readonly repo: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  private headers(accept: string): Record<string, string> {
    const h: Record<string, string> = {
      Accept: accept,
      "User-Agent": "oddsidian-relay",
      "X-GitHub-Api-Version": "2022-11-28"
    };
    if (this.token) h.Authorization = `Bearer ${this.token}`;
    return h;
  }

  async list(): Promise<Release[]> {
    const out: Release[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await this.fetchImpl(`https://api.github.com/repos/${this.repo}/releases?per_page=100&page=${page}`, {
        headers: this.headers("application/vnd.github+json")
      });
      if (!res.ok) throw new Error(`GitHub releases: ${res.status} ${await res.text()}`);
      const batch = (await res.json()) as GhRelease[];
      for (const r of batch) {
        out.push({ tag: r.tag_name, draft: r.draft, assets: r.assets.map((a) => ({ name: a.name, url: a.url })) });
      }
      if (batch.length < 100) break;
    }
    return out;
  }

  async download(asset: ReleaseAsset): Promise<Buffer> {
    // fetch follows the redirect to GitHub's storage and drops Authorization cross-origin.
    const res = await this.fetchImpl(asset.url, { headers: this.headers("application/octet-stream") });
    if (!res.ok) throw new Error(`GitHub asset ${asset.name}: ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}
