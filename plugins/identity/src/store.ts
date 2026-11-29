// Every team profile of `.people/`, kept in memory. Obsidian doesn't index dot-folders, so the
// files go through the vault adapter and are re-read when teammates' changes may have arrived
// (adapter events, window focus, a slow timer). No `obsidian` import: tests pass a fake adapter.
import {
  PEOPLE_DIR,
  type Person,
  newPersonId,
  parsePerson,
  parsePersonPath,
  personPath,
  serializePerson
} from "@oddsidian/shared";

/** The part of Obsidian's DataAdapter we use. */
export interface Adapter {
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<{ files: string[]; folders: string[] }>;
  read(path: string): Promise<string>;
  write(path: string, data: string): Promise<void>;
  mkdir(path: string): Promise<void>;
}

export class PeopleStore {
  private people = new Map<string, Person>();
  /** Last text seen per file, to tell real changes from rescans. */
  private texts = new Map<string, string>();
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

  get(id: string): Person | null {
    return this.people.get(id) ?? null;
  }

  /** Sorted by name. */
  all(): Person[] {
    return [...this.people.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  newId(name: string): string {
    return newPersonId(name, (id) => this.people.has(id));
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
    const files = (await this.adapter.exists(PEOPLE_DIR)) ? (await this.adapter.list(PEOPLE_DIR)).files : [];
    const next = new Map<string, Person>();
    const texts = new Map<string, string>();
    let changed = false;
    for (const file of files) {
      const id = parsePersonPath(file);
      if (!id) continue;
      let text: string;
      try {
        text = await this.adapter.read(file);
      } catch {
        continue;
      }
      texts.set(id, text);
      if (this.texts.get(id) !== text) changed = true;
      const p = parsePerson(text, id);
      // The file name is the id: a copied file with a stale id inside still counts once.
      if (p) next.set(id, { ...p, id });
    }
    if (texts.size !== this.texts.size) changed = true;
    this.people = next;
    this.texts = texts;
    if (changed) this.emit();
  }

  async save(p: Person): Promise<void> {
    if (!(await this.adapter.exists(PEOPLE_DIR))) await this.adapter.mkdir(PEOPLE_DIR);
    const text = serializePerson(p);
    if (this.texts.get(p.id) === text) return;
    await this.adapter.write(personPath(p.id), text);
    this.texts.set(p.id, text);
    this.people.set(p.id, parsePerson(text, p.id)!);
    this.emit();
  }
}
