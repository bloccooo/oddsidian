// Every share of `.shares/`, kept in memory. Obsidian doesn't index dot-folders, so the files go
// through the vault adapter and are re-read when teammates' changes may have arrived (adapter
// events, window focus, a slow timer). No `obsidian` import: tests pass a fake adapter.
import {
  SHARES_DIR,
  type Share,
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

/** The part of Obsidian's DataAdapter we use. */
export interface Adapter {
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
}

export class ShareStore {
  private shares = new Map<string, Share>();
  /** Last text seen per file, to tell real changes from rescans. */
  private texts = new Map<string, string>();
  private listeners = new Set<() => void>();
  private scanning: Promise<void> | null = null;
  private rescanQueued = false;

  constructor(
    private readonly adapter: Adapter,
    private readonly now: () => Date = () => new Date()
  ) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  get(slug: string): Share | null {
    return this.shares.get(slug) ?? null;
  }

  /** Sorted by name. */
  all(): Share[] {
    return [...this.shares.values()].sort((a, b) => a.name.localeCompare(b.name));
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

  /** Re-reads the folder. Concurrent calls coalesce into one extra scan. */
  scan(): Promise<void> {
    if (this.scanning) {
      this.rescanQueued = true;
      return this.scanning;
    }
    this.scanning = (async () => {
      try {
        do {
          this.rescanQueued = false;
          await this.scanOnce();
        } while (this.rescanQueued);
      } finally {
        this.scanning = null;
      }
    })();
    return this.scanning;
  }

  private async scanOnce() {
    const files = (await this.adapter.exists(SHARES_DIR)) ? (await this.adapter.list(SHARES_DIR)).files : [];
    const next = new Map<string, Share>();
    const texts = new Map<string, string>();
    let changed = false;
    for (const file of files) {
      const slug = parseSharePath(file);
      if (!slug) continue;
      let text: string;
      try {
        text = await this.adapter.read(file);
      } catch {
        continue;
      }
      texts.set(slug, text);
      if (this.texts.get(slug) !== text) changed = true;
      const s = parseShare(text, slug);
      if (s) next.set(slug, s);
    }
    if (texts.size !== this.texts.size) changed = true;
    this.shares = next;
    this.texts = texts;
    if (changed) this.emit();
  }

  /** Writes a share file. Returns its vault path (to push it). */
  async save(s: Share): Promise<string> {
    if (!(await this.adapter.exists(SHARES_DIR))) await this.adapter.mkdir(SHARES_DIR);
    const file = sharePath(s.slug);
    const text = serializeShare(s);
    if (this.texts.get(s.slug) !== text) {
      await this.adapter.write(file, text);
      this.texts.set(s.slug, text);
      this.shares.set(s.slug, parseShare(text, s.slug)!);
      this.emit();
    }
    return file;
  }

  async create(name: string, paths: string[], createdBy: string, expires: string | null = null): Promise<Share> {
    await this.scan(); // don't reuse a slug a teammate just took
    const share: Share = {
      slug: newShareSlug(name, (slug) => this.shares.has(slug)),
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
    const current = this.shares.get(slug);
    if (!current) return null;
    const share = change(current);
    return { share, file: await this.save(share) };
  }

  async delete(slug: string): Promise<string> {
    const file = sharePath(slug);
    if (await this.adapter.exists(file)) await this.adapter.remove(file);
    this.shares.delete(slug);
    this.texts.delete(slug);
    this.emit();
    return file;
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
