// Every share of `.shares/`, kept in memory (see FolderStore in shared).
import {
  FolderStore,
  SHARES_DIR,
  type Share,
  type VaultAdapter,
  addPath,
  coveringPath,
  newShareSlug,
  newShareToken,
  parseShare,
  parseSharePath,
  renameInPaths,
  serializeShare,
  sharePath
} from "@oddsidian/shared";

export type Adapter = VaultAdapter;

export class ShareStore extends FolderStore<Share> {
  constructor(
    adapter: Adapter,
    private readonly now: () => Date = () => new Date()
  ) {
    super(adapter, {
      dir: SHARES_DIR,
      keyOfPath: parseSharePath,
      pathOf: sharePath,
      keyOf: (s) => s.slug,
      parse: parseShare,
      serialize: serializeShare
    });
  }

  /** Sorted by name. */
  all(): Share[] {
    return this.values().sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Shares that include `path` (itself or through a shared folder), with the covering path. */
  containing(path: string): { share: Share; via: string }[] {
    const out: { share: Share; via: string }[] = [];
    for (const share of this.all()) {
      const via = coveringPath(share, path);
      if (via) out.push({ share, via });
    }
    return out;
  }

  /** Every path shared directly by some share (for the explorer badges). */
  sharedPaths(): Set<string> {
    return new Set(this.all().flatMap((s) => s.paths));
  }

  async create(name: string, paths: string[], createdBy: string, expires: string | null = null): Promise<Share> {
    await this.scan(); // don't reuse a slug a teammate just took
    const share: Share = {
      slug: newShareSlug(name, (slug) => this.has(slug)),
      name: name.trim() || "Share",
      token: newShareToken(),
      access: "link",
      paths: paths.reduce<string[]>((acc, p) => addPath(acc, p), []),
      expires,
      createdBy,
      createdAt: this.now().toISOString()
    };
    await this.save(share);
    return share;
  }

  async update(slug: string, change: (s: Share) => Share): Promise<{ share: Share; file: string } | null> {
    const current = this.get(slug);
    if (!current) return null;
    const share = change(current);
    return { share, file: await this.save(share) };
  }

  /**
   * A file or folder was moved/renamed on this computer: rewrites the paths of every share.
   * Returns the share files that changed. (Teammates' renames arrive with their updated share files.)
   */
  async renamed(from: string, to: string): Promise<string[]> {
    const changed: string[] = [];
    for (const s of this.all()) {
      const paths = renameInPaths(s.paths, from, to);
      if (paths) changed.push(await this.save({ ...s, paths }));
    }
    return changed;
  }
}
