// Team data kept as one JSON file per item in a dot-folder (`.people/`, `.shares/`), held in
// memory. Obsidian doesn't index dot-folders, so the files go through the vault adapter and are
// re-read when teammates' changes may have arrived (adapter events, window focus, a slow timer).
// No `obsidian` import: tests pass a fake adapter.

/** The part of Obsidian's DataAdapter the stores use. */
export interface VaultAdapter {
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  remove(path: string): Promise<void>;
}

/** Change listeners: `add` returns the function that removes the listener again. */
export class Listeners {
  private fns = new Set<() => void>();

  add(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  emit(): void {
    for (const fn of this.fns) fn();
  }
}

/**
 * Wraps a rescan so calls during a run don't start a second one at the same time: they wait for
 * the current run, which then goes once more to pick up what changed meanwhile.
 */
export function coalesce(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;
  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await run();
        } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  };
}

/** How one kind of item maps to files. */
export interface FolderSpec<T> {
  /** The folder, e.g. `.people`. */
  dir: string;
  /** File path → key (e.g. a profile id), or null for files that aren't items. */
  keyOfPath(path: string): string | null;
  pathOf(key: string): string;
  keyOf(item: T): string;
  /** Null for broken files (skipped). */
  parse(text: string, key: string): T | null;
  serialize(item: T): string;
}

export class FolderStore<T> {
  private items = new Map<string, T>();
  /** Last text seen per file, to tell real changes from rescans. */
  private texts = new Map<string, string>();
  private listeners = new Listeners();

  constructor(
    protected readonly adapter: VaultAdapter,
    private readonly spec: FolderSpec<T>
  ) {}

  onChange(fn: () => void): () => void {
    return this.listeners.add(fn);
  }

  get(key: string): T | null {
    return this.items.get(key) ?? null;
  }

  has(key: string): boolean {
    return this.items.has(key);
  }

  /** In no particular order. */
  values(): T[] {
    return [...this.items.values()];
  }

  /** Re-reads the folder. Concurrent calls coalesce into one extra scan. */
  readonly scan = coalesce(() => this.scanOnce());

  private async scanOnce() {
    const { dir } = this.spec;
    const files = (await this.adapter.exists(dir)) ? (await this.adapter.list(dir)).files : [];
    const next = new Map<string, T>();
    const texts = new Map<string, string>();
    let changed = false;
    for (const file of files) {
      const key = this.spec.keyOfPath(file);
      if (!key) continue;
      let text: string;
      try {
        text = await this.adapter.read(file);
      } catch {
        continue;
      }
      texts.set(key, text);
      if (this.texts.get(key) !== text) changed = true;
      const item = this.spec.parse(text, key);
      if (item) next.set(key, item);
    }
    if (texts.size !== this.texts.size) changed = true;
    this.items = next;
    this.texts = texts;
    if (changed) this.listeners.emit();
  }

  /** Writes an item's file (skipped when nothing changed). Returns its vault path. */
  async save(item: T): Promise<string> {
    const { dir } = this.spec;
    if (!(await this.adapter.exists(dir))) await this.adapter.mkdir(dir);
    const key = this.spec.keyOf(item);
    const file = this.spec.pathOf(key);
    const text = this.spec.serialize(item);
    if (this.texts.get(key) !== text) {
      await this.adapter.write(file, text);
      this.texts.set(key, text);
      const saved = this.spec.parse(text, key);
      if (saved) this.items.set(key, saved);
      this.listeners.emit();
    }
    return file;
  }

  /** Deletes an item's file. Returns its vault path. */
  async delete(key: string): Promise<string> {
    const file = this.spec.pathOf(key);
    if (await this.adapter.exists(file)) await this.adapter.remove(file);
    this.items.delete(key);
    this.texts.delete(key);
    this.listeners.emit();
    return file;
  }
}
