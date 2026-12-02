// Conflict mode: the files to resolve and the choices made so far. While a session is active,
// syncing is paused. Git isn't touched until "Finish sync", so cancelling = forgetting this.
// No Obsidian imports: storage is injected (device-local storage in the plugin, memory in tests).
import { type ConflictedFile, type Resolution, sameVersions, teammatesLabel } from "../git/conflicts";

export interface SessionFile extends ConflictedFile {
  choice: Resolution | null;
  /**
   * Why this file needs another look: its versions changed after a choice was made ("you"
   * edited it, or a "teammate" pushed again), or it's a "new" conflict found when finishing.
   */
  recheck?: "you" | "teammate" | "new";
  /**
   * The line-by-line result as edited so far (text files), kept across restarts. Only used once
   * the user clicks "Use this version" (choice "custom").
   */
  draft?: string;
}

export interface SessionData {
  version: 1;
  startedAt: number;
  files: SessionFile[];
}

/** Where the session is kept: this device only, never in a synced file. */
export interface SessionStorage {
  load(): unknown;
  save(data: SessionData | null): void;
}

export class ConflictSession {
  private data: SessionData | null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: SessionStorage) {
    this.data = parseSession(storage.load());
  }

  get active(): boolean {
    return this.data !== null;
  }

  get files(): readonly SessionFile[] {
    return this.data?.files ?? [];
  }

  get paths(): string[] {
    return this.files.map((f) => f.path);
  }

  has(path: string): boolean {
    return this.files.some((f) => f.path === path);
  }

  file(path: string): SessionFile | undefined {
    return this.files.find((f) => f.path === path);
  }

  /** Files still without a choice. */
  get left(): number {
    return this.files.filter((f) => !f.choice).length;
  }

  get done(): boolean {
    return this.active && this.left === 0;
  }

  /** "Ada", "Ada and Ben"… */
  get teammates(): string {
    return teammatesLabel(this.files);
  }

  /** Enter conflict mode (or refresh it with newly found conflicts, keeping valid choices). */
  start(files: ConflictedFile[]): void {
    if (this.data) {
      this.reconcile(files);
      return;
    }
    this.data = { version: 1, startedAt: Date.now(), files: files.map((f) => ({ ...f, choice: null })) };
    this.changed();
  }

  choose(path: string, choice: Resolution | null): void {
    const f = this.data?.files.find((x) => x.path === path);
    if (!f) return;
    f.choice = choice;
    delete f.recheck;
    if (choice?.pick === "custom") f.draft = choice.content;
    this.changed();
  }

  /**
   * The line-by-line result was edited. Saved right away; a choice made earlier no longer
   * matches what's on screen, so the file needs a choice again. Listeners only hear about it
   * when that happens (so the editor isn't redrawn on every keystroke).
   */
  setDraft(path: string, text: string): void {
    const f = this.data?.files.find((x) => x.path === path);
    if (!f || f.draft === text) return;
    f.draft = text;
    const unchose = f.choice !== null && !(f.choice.pick === "custom" && f.choice.content === text);
    if (unchose) f.choice = null;
    if (unchose) this.changed();
    else this.storage.save(this.data);
  }

  /**
   * Compare with the conflicts as they are now. Choices stay where all three versions are the
   * same; otherwise the file needs another look. Returns every file's choice when all are
   * decided, else null.
   */
  reconcile(now: ConflictedFile[]): Map<string, Resolution> | null {
    if (!this.data) return null;
    const before = new Map(this.data.files.map((f) => [f.path, f]));
    this.data.files = now.map((d): SessionFile => {
      const prev = before.get(d.path);
      if (!prev) return { ...d, choice: null, recheck: "new" };
      if (sameVersions(prev, d))
        return {
          ...d,
          choice: prev.choice,
          ...(prev.recheck ? { recheck: prev.recheck } : {}),
          ...(prev.draft !== undefined ? { draft: prev.draft } : {})
        };
      // Versions changed: an edited line-by-line result was based on the old ones, so it's dropped.
      if (!prev.choice) return { ...d, choice: null, ...(prev.recheck ? { recheck: prev.recheck } : {}) };
      return { ...d, choice: null, recheck: prev.ours !== d.ours ? "you" : "teammate" };
    });
    this.changed();
    if (this.data.files.some((f) => !f.choice)) return null;
    return new Map(this.data.files.map((f) => [f.path, f.choice!]));
  }

  /** Leave conflict mode (finished, or cancelled: choices are forgotten). */
  end(): void {
    if (!this.data) return;
    this.data = null;
    this.changed();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    this.storage.save(this.data);
    for (const fn of this.listeners) fn();
  }
}

function parseSession(raw: unknown): SessionData | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Partial<SessionData>;
  if (d.version !== 1 || !Array.isArray(d.files) || d.files.length === 0) return null;
  return { version: 1, startedAt: Number(d.startedAt) || Date.now(), files: d.files };
}

interface QueuedPush {
  paths: string[];
  message: string;
  resolve: (pushed: boolean) => void;
}

/**
 * Pushes asked by other plugins (`oddPushFiles`, e.g. Odd Share) while syncing is paused.
 * They wait here and are sent after Finish or Cancel; their files are already saved on disk.
 */
export class PushQueue {
  private items: QueuedPush[] = [];

  get size(): number {
    return this.items.length;
  }

  add(paths: string[], message: string): Promise<boolean> {
    return new Promise((resolve) => this.items.push({ paths, message, resolve }));
  }

  /** Empties the queue and runs each push in order; `run` resolves true when it was pushed. */
  async drain(run: (paths: string[], message: string) => Promise<boolean>): Promise<void> {
    const items = this.items;
    this.items = [];
    for (const item of items) {
      let ok = false;
      try {
        ok = await run(item.paths, item.message);
      } catch (e) {
        console.error("[odd-git-sync] queued push failed", e);
      }
      item.resolve(ok);
    }
  }
}
