// Keeps every thread of `.comments/` in memory. Obsidian never indexes dot-folders, so files
// are read and written through the vault adapter and re-scanned for teammates' changes
// (after a git pull) on focus, on adapter events and every few seconds.
// No `obsidian` import: the adapter is passed in, so tests can use a fake.
import {
  ARCHIVE_DIR,
  COMMENTS_DIR,
  isExpired,
  newId,
  parseThread,
  parseThreadPath,
  serializeThread,
  threadPath,
  type Thread
} from "./thread";

/** The part of Obsidian's DataAdapter we use. */
export interface Adapter {
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  remove(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  stat(path: string): Promise<{ mtime: number; size: number } | null>;
}

interface Entry {
  thread: Thread;
  /** File path it was loaded from / written to. */
  file: string;
  mtime: number;
  size: number;
}

export class ThreadStore {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private scanning: Promise<void> | null = null;
  private rescanQueued = false;

  constructor(private readonly adapter: Adapter) {}

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  get(id: string): Thread | undefined {
    return this.entries.get(id)?.thread;
  }

  all(): Thread[] {
    return [...this.entries.values()].map((e) => e.thread);
  }

  open(): Thread[] {
    return this.all().filter((t) => !t.resolved);
  }

  forFile(path: string): Thread[] {
    return this.all().filter((t) => t.path === path);
  }

  newId(): string {
    return newId((id) => this.entries.has(id));
  }

  /** Re-reads changed thread files. Concurrent calls coalesce into one extra scan. */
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

  private async listDir(dir: string): Promise<string[]> {
    try {
      if (!(await this.adapter.exists(dir))) return [];
      return (await this.adapter.list(dir)).files;
    } catch {
      return [];
    }
  }

  private async scanOnce() {
    const files = [...(await this.listDir(COMMENTS_DIR)), ...(await this.listDir(ARCHIVE_DIR))];
    const seen = new Set<string>();
    let changed = false;
    for (const file of files) {
      const parsed = parseThreadPath(file);
      if (!parsed) continue;
      // The same id both open and resolved (a teammate reopened it while we resolved it…):
      // the open one wins, it's the one people still have to deal with.
      if (seen.has(parsed.id) && parsed.resolved) continue;
      seen.add(parsed.id);
      const stat = await this.adapter.stat(file).catch(() => null);
      if (!stat) continue;
      const known = this.entries.get(parsed.id);
      if (known && known.file === file && known.mtime === stat.mtime && known.size === stat.size) continue;
      let thread: Thread | null = null;
      try {
        thread = parseThread(await this.adapter.read(file), parsed.id);
      } catch {
        thread = null;
      }
      if (!thread) continue;
      // The folder decides whether it's resolved (a moved file is the source of truth).
      if (!parsed.resolved) delete thread.resolved;
      else thread.resolved ??= { by: "", at: new Date(stat.mtime).toISOString() };
      thread.id = parsed.id;
      this.entries.set(parsed.id, { thread, file, mtime: stat.mtime, size: stat.size });
      changed = true;
    }
    for (const id of [...this.entries.keys()]) {
      if (!seen.has(id)) {
        this.entries.delete(id);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Writes a thread to `.comments/` or `.comments/archive/` (moving it if needed). */
  async save(thread: Thread): Promise<void> {
    const file = threadPath(thread.id, Boolean(thread.resolved));
    const dir = thread.resolved ? ARCHIVE_DIR : COMMENTS_DIR;
    if (!(await this.adapter.exists(COMMENTS_DIR))) await this.adapter.mkdir(COMMENTS_DIR);
    if (dir !== COMMENTS_DIR && !(await this.adapter.exists(dir))) await this.adapter.mkdir(dir);
    await this.adapter.write(file, serializeThread(thread));
    const previous = this.entries.get(thread.id);
    if (previous && previous.file !== file && (await this.adapter.exists(previous.file))) {
      await this.adapter.remove(previous.file);
    }
    const stat = await this.adapter.stat(file).catch(() => null);
    this.entries.set(thread.id, { thread, file, mtime: stat?.mtime ?? 0, size: stat?.size ?? 0 });
    this.emit();
  }

  async delete(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (await this.adapter.exists(entry.file)) await this.adapter.remove(entry.file);
    this.entries.delete(id);
    this.emit();
  }

  /** Deletes resolved threads older than a month. Returns how many. */
  async cleanup(now = new Date()): Promise<number> {
    let n = 0;
    for (const t of this.all()) {
      if (!isExpired(t, now)) continue;
      await this.delete(t.id);
      n++;
    }
    return n;
  }
}
