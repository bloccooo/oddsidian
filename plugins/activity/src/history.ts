// Reads the vault's git history (through Odd Git Sync's read-only git) into an ephemeral cache,
// and remembers what was seen. No `obsidian` import: git, storage and the clock are passed in.
//
// - cache.json (gitignored plugin folder): parsed commits inside the current window, plugin
//   version changes, and "seen batches" (where Mark all as seen / a click cut the sessions).
//   Only new commits are read on refresh; what falls out of the window is dropped. Rebuilding
//   it loses the exact cut points, by design.
// - The seen point (a commit) and seen comment counts are kept in local storage, so a rebuilt
//   cache still knows roughly what you've seen.
import { type GitReadResult, LOCK_PATH, MANAGER_MANIFEST } from "@oddsidian/shared";
import { type Commit, type VersionChange, diffLock, diffManager, logArgs, parseLog } from "./log";
import { DAY, windowStart } from "./timeline";

export type GitRead = (args: string[]) => Promise<GitReadResult>;

export interface Store {
  readCache(): Promise<string | null>;
  writeCache(data: string): Promise<void>;
  load<T>(key: string, fallback: T): T;
  save(key: string, value: unknown): void;
}

export interface WindowOptions {
  /** About how many file changes to show (walks back until reached). */
  budget: number;
  minDays: number;
  maxDays: number;
}

interface Cache {
  version: 1;
  head: string;
  /** Everything committed since this moment is loaded (ms). */
  since: number;
  /** Newest first. */
  commits: Commit[];
  versions: Record<string, VersionChange[]>;
  /** Seen batch per commit, for cutting sessions where things were marked seen. */
  batches: Record<string, number>;
  nextBatch: number;
}

const CACHE_VERSION = 1;
const FIRST_SPAN = 14 * DAY;
const SEEN_HEAD_KEY = "odd-activity:seenHead";
const SEEN_COMMENTS_KEY = "odd-activity:seenComments";

/** What the Activity tab says when the history can't be read (the raw git text goes to the console). */
export const NO_GIT = "Git isn't installed (or Obsidian can't find it).";
export const NOT_A_REPO = "This vault isn't set up for syncing yet, so there's no history to show.";
export const READ_FAILED = "Couldn't read the vault's history. Try Refresh, or ask whoever set up syncing.";

function emptyCache(now: number): Cache {
  return { version: CACHE_VERSION, head: "", since: now, commits: [], versions: {}, batches: {}, nextBatch: 1 };
}

export class History {
  private cache: Cache | null = null;
  /** Commits that arrived after the seen point. */
  private fresh = new Set<string>();
  private seenComments: Record<string, number>;
  /** Visible window start (ms) after the last refresh. */
  start = 0;

  constructor(
    private readonly git: GitRead,
    private readonly store: Store,
    private readonly now: () => number = Date.now
  ) {
    this.seenComments = store.load<Record<string, number>>(SEEN_COMMENTS_KEY, {});
  }

  get commits(): Commit[] {
    return this.cache?.commits ?? [];
  }

  get head(): string {
    return this.cache?.head ?? "";
  }

  // ------------------------------------------------------------ git

  private async must(args: string[]): Promise<string> {
    const r = await this.git(args);
    if (r.code === 127) throw new Error(NO_GIT);
    if (r.code !== 0) throw new Error(READ_FAILED, { cause: r.stderr.trim() || `git ${args[0]} failed` });
    return r.stdout;
  }

  /** The current commit, or "" for a repository without commits yet. Throws outside a repository. */
  async currentHead(): Promise<string> {
    const r = await this.git(["rev-parse", "--verify", "--quiet", "HEAD"]);
    if (r.code === 127) throw new Error(NO_GIT);
    if (r.code === 0) return r.stdout.trim();
    // No HEAD: a new repository, or no repository at all (which would look like a quiet vault).
    const inside = await this.git(["rev-parse", "--is-inside-work-tree"]);
    if (inside.code === 127) throw new Error(NO_GIT);
    if (inside.code !== 0) throw new Error(NOT_A_REPO, { cause: inside.stderr.trim() });
    return "";
  }

  private async show(rev: string, path: string): Promise<string | null> {
    const r = await this.git(["show", `${rev}:${path}`]);
    return r.code === 0 ? r.stdout : null;
  }

  private async loadRange(since: number, until?: number): Promise<Commit[]> {
    const range = [`--since=${new Date(since).toISOString()}`];
    if (until !== undefined) range.push(`--until=${new Date(until).toISOString()}`);
    return parseLog(await this.must(logArgs([...range, "HEAD"])));
  }

  // ------------------------------------------------------------ refresh

  private async readCache(): Promise<Cache> {
    if (this.cache) return this.cache;
    try {
      const raw = await this.store.readCache();
      const data = raw ? (JSON.parse(raw) as Cache) : null;
      if (data?.version === CACHE_VERSION && Array.isArray(data.commits)) return data;
    } catch {
      // broken cache: rebuild
    }
    return emptyCache(this.now());
  }

  /**
   * Brings the cache up to date with HEAD and the window, works out what's new, saves.
   * `extraDays` / `budgetScale` widen the window for "Show older" (this session only).
   */
  async refresh(win: WindowOptions, more = 0): Promise<void> {
    const now = this.now();
    let cache = await this.readCache();
    const head = await this.currentHead();

    if (cache.head && cache.head !== head) {
      const known = head ? await this.git(["merge-base", "--is-ancestor", cache.head, head]) : null;
      if (known?.code === 0) {
        const added = parseLog(await this.must(logArgs([`${cache.head}..${head}`])));
        const have = new Set(cache.commits.map((c) => c.hash));
        cache.commits = [...added.filter((c) => !have.has(c.hash)), ...cache.commits];
      } else {
        // History was rewritten (or the vault changed): start over.
        cache = emptyCache(now);
      }
    }
    if (!head) cache = emptyCache(now);
    cache.head = head;
    this.cache = cache;

    // Load older commits until the window is covered.
    const budget = win.budget * 2 ** more;
    const maxDays = win.maxDays + more * 90;
    const floor = now - maxDays * DAY;
    let start = windowStart(cache.commits, now, budget, win.minDays, maxDays);
    while (head && start < cache.since && cache.since > floor) {
      const span = Math.max(FIRST_SPAN, 2 * (now - cache.since));
      const from = Math.max(floor, now - span);
      const older = await this.loadRange(from, cache.commits.length ? cache.since : undefined);
      const have = new Set(cache.commits.map((c) => c.hash));
      cache.commits = [...cache.commits, ...older.filter((c) => !have.has(c.hash))].sort((a, b) => b.at - a.at);
      cache.since = from;
      start = windowStart(cache.commits, now, budget, win.minDays, maxDays);
    }
    this.start = start;

    // Plugin versions of commits touching the lock file or Odd Manager.
    for (const c of cache.commits) {
      if (cache.versions[c.hash]) continue;
      const lock = c.files.find((f) => f.path === LOCK_PATH);
      const manager = c.files.find((f) => f.path === MANAGER_MANIFEST);
      if (!lock && !manager) continue;
      const changes: VersionChange[] = [];
      if (lock) {
        changes.push(
          ...diffLock(
            await this.show(`${c.hash}^`, LOCK_PATH),
            lock.status === "D" ? null : await this.show(c.hash, LOCK_PATH)
          )
        );
      }
      if (manager) {
        changes.push(
          ...diffManager(
            await this.show(`${c.hash}^`, MANAGER_MANIFEST),
            manager.status === "D" ? null : await this.show(c.hash, MANAGER_MANIFEST)
          )
        );
      }
      cache.versions[c.hash] = changes;
    }

    // What arrived since the seen point.
    let seenHead = this.store.load<string>(SEEN_HEAD_KEY, "");
    this.fresh = new Set();
    if (head && !seenHead) {
      // First run on this device: everything so far counts as seen.
      seenHead = head;
      this.store.save(SEEN_HEAD_KEY, seenHead);
    } else if (head && seenHead !== head) {
      const r = await this.git(["rev-list", `${seenHead}..${head}`]);
      if (r.code === 0) this.fresh = new Set(r.stdout.split("\n").filter(Boolean));
      else this.store.save(SEEN_HEAD_KEY, head); // the seen commit is gone (history rewritten)
    }

    this.prune(Math.min(start, now - win.minDays * DAY));
    await this.save();
  }

  /** Drops commits (and their notes) older than `before`, unless they're needed. */
  private prune(before: number) {
    const cache = this.cache;
    if (!cache) return;
    cache.commits = cache.commits.filter((c) => c.at >= before);
    cache.since = Math.max(cache.since, before);
    const keep = new Set(cache.commits.map((c) => c.hash));
    for (const map of [cache.versions, cache.batches]) {
      for (const hash of Object.keys(map)) if (!keep.has(hash)) delete map[hash];
    }
  }

  private async save() {
    if (this.cache) await this.store.writeCache(JSON.stringify(this.cache));
  }

  // ------------------------------------------------------------ seen

  versionsOf(hash: string): VersionChange[] | undefined {
    return this.cache?.versions[hash];
  }

  batchOf(hash: string): number | "new" {
    const b = this.cache?.batches[hash];
    if (b !== undefined) return b;
    return this.fresh.has(hash) ? "new" : 0;
  }

  seenMessages(threadId: string): number {
    return this.seenComments[threadId] ?? 0;
  }

  /** Seen comment counts start from "everything there is" the first time (see `refresh`). */
  baselineComments(threads: { id: string; messages: unknown[] }[]) {
    if (this.store.load<boolean>("odd-activity:commentsBaseline", false)) return;
    for (const t of threads) this.seenComments[t.id] = t.messages.length;
    this.store.save(SEEN_COMMENTS_KEY, this.seenComments);
    this.store.save("odd-activity:commentsBaseline", true);
  }

  /** Forgets seen counts of threads that don't exist any more. */
  pruneComments(threadIds: Set<string>) {
    let changed = false;
    for (const id of Object.keys(this.seenComments)) {
      if (!threadIds.has(id)) {
        delete this.seenComments[id];
        changed = true;
      }
    }
    if (changed) this.store.save(SEEN_COMMENTS_KEY, this.seenComments);
  }

  /** These commits become seen, as one batch (their sessions are cut from the rest). */
  async markCommitsSeen(hashes: string[]) {
    const cache = this.cache;
    if (!cache) return;
    const batch = cache.nextBatch++;
    for (const h of hashes) if (this.batchOf(h) === "new") cache.batches[h] = batch;
    await this.save();
  }

  markThreadSeen(threadId: string, count: number) {
    if ((this.seenComments[threadId] ?? 0) >= count) return;
    this.seenComments[threadId] = count;
    this.store.save(SEEN_COMMENTS_KEY, this.seenComments);
  }

  /** "Mark all as seen": every new commit (one batch) and every comment so far. */
  async markAllSeen(threads: { id: string; messages: unknown[] }[]) {
    const cache = this.cache;
    if (cache?.head) {
      await this.markCommitsSeen([...this.fresh]);
      this.store.save(SEEN_HEAD_KEY, cache.head);
    }
    for (const t of threads) this.seenComments[t.id] = Math.max(this.seenComments[t.id] ?? 0, t.messages.length);
    this.store.save(SEEN_COMMENTS_KEY, this.seenComments);
  }
}
