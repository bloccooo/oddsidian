import { GIT_READ_METHOD, type GitReadResult } from "@oddsidian/shared";
import { commentsApi } from "@oddsidian/shared/comments";
import { identityApi, personDisplay } from "@oddsidian/shared/identity";
import { loadLocal, pluginMethod } from "@oddsidian/shared/obsidian";
import type { PersonDisplay } from "@oddsidian/shared";
import { Plugin, debounce, normalizePath } from "obsidian";
import { commitAuthor, messageAuthor } from "./authors";
import { History, type WindowOptions } from "./history";
import type { Commit } from "./log";
import { ActivitySettingTab, AMOUNT_BUDGET, MIN_DAYS, loadSettings, type ActivitySettings } from "./settings";
import { buildTimeline, type Item, localDay } from "./timeline";
import { ACTIVITY_VIEW_TYPE, ActivityView, firstIcon } from "./view";

const CHECK_MS = 60_000;
/** At launch, Odd Git Sync and Odd Comments may still be starting: problems wait this long to show. */
const WARM_UP_MS = 5_000;

export default class ActivityPlugin extends Plugin {
  prefs!: ActivitySettings;
  history!: History;
  items: Item[] = [];
  /** Plain-language problem from the last refresh ("" when fine). */
  error = "";
  loading = false;
  /** True until the first good read, or WARM_UP_MS after launch: the tab shows a spinner, not problems. */
  warmingUp = true;
  lastRefresh = 0;
  /** "Show older" clicks this session (each one doubles how much is shown). */
  more = 0;
  private ribbon!: HTMLElement;
  private running: Promise<void> | null = null;
  private again = false;
  private myEmail = "";
  /** Names seen on commits, for people without a profile. */
  private names = new Map<string, string>();
  private readonly checkSoon = debounce(() => void this.checkHead(), 1500, true);

  override async onload() {
    this.prefs = loadSettings(this.app);
    this.history = this.makeHistory();

    this.registerView(ACTIVITY_VIEW_TYPE, (leaf) => new ActivityView(leaf, this));
    this.addSettingTab(new ActivitySettingTab(this.app, this));
    this.ribbon = this.addRibbonIcon(firstIcon("house", "home"), "Activity: what happened", () => void this.openView());
    this.ribbon.addClass("odd-activity-ribbon");

    this.addCommand({ id: "open", name: "Open the activity tab", callback: () => void this.openView() });
    this.addCommand({ id: "mark-seen", name: "Mark all activity as seen", callback: () => void this.markAllSeen() });
    this.addCommand({ id: "refresh", name: "Refresh the activity", callback: () => void this.refresh() });

    this.registerDomEvent(window, "focus", () => this.checkSoon());
    this.registerInterval(window.setInterval(() => void this.checkHead(), CHECK_MS));

    this.app.workspace.onLayoutReady(() => {
      if (this.prefs.openAtStartup) void this.openView();
      void this.refresh();
      const timer = window.setTimeout(() => void this.endWarmUp(), WARM_UP_MS);
      this.register(() => window.clearTimeout(timer));
    });
  }

  // ------------------------------------------------------------ other plugins call these

  /** Odd Git Sync, after each status refresh (sync, pull, save…). */
  oddSyncStateChanged() {
    this.checkSoon();
  }

  /** Odd Comments, when threads change. */
  commentsChanged() {
    this.rebuild();
  }

  /** Odd Comments, when a thread is shown: it counts as seen. */
  oddCommentThreadOpened(id: string) {
    const t = commentsApi(this.app)
      ?.threads()
      .find((x) => x.id === id);
    if (t) this.history.markThreadSeen(id, t.messages.length);
    this.rebuild();
  }

  /** Odd Identity, when a profile changes. */
  oddIdentityChanged() {
    this.rebuild();
  }

  // ------------------------------------------------------------ data

  private gitRead(args: string[]): Promise<GitReadResult> {
    const read = pluginMethod<(a: string[]) => Promise<GitReadResult>>(this.app, GIT_READ_METHOD);
    if (!read) {
      return Promise.reject(new Error("Odd Activity reads the vault history through Odd Git Sync: turn it on."));
    }
    return read(args);
  }

  /** Warm-up over: if reading still failed, try once more and show why (Git Sync off, …). */
  private async endWarmUp() {
    if (!this.warmingUp) return;
    this.warmingUp = false;
    if (this.error) await this.refresh();
    else this.renderViews();
  }

  windowOptions(): WindowOptions {
    return { budget: AMOUNT_BUDGET[this.prefs.amount], minDays: MIN_DAYS, maxDays: this.prefs.maxMonths * 30 };
  }

  /** Re-reads the history only when there are new commits. */
  private async checkHead() {
    if (this.running) return;
    try {
      const head = await this.history.currentHead();
      if (head !== this.history.head) await this.refresh();
    } catch {
      // shown by the next full refresh
    }
  }

  /** Reads new history, then redraws. One at a time; a call while busy runs once more after. */
  async refresh(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.loading = true;
    this.renderViews();
    this.running = (async () => {
      try {
        do {
          this.again = false;
          const email = await this.gitRead(["config", "--get", "user.email"]).catch(() => null);
          this.myEmail = email?.code === 0 ? email.stdout.trim().toLowerCase() : "";
          await this.history.refresh(this.windowOptions(), this.more);
          const api = commentsApi(this.app);
          if (api) {
            const threads = api.threads();
            this.history.baselineComments(threads);
            this.history.pruneComments(new Set(threads.map((t) => t.id)));
          }
        } while (this.again);
        this.error = "";
        this.warmingUp = false;
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        if (!this.warmingUp) console.warn("[odd-activity]", e, e instanceof Error && e.cause ? e.cause : "");
      } finally {
        this.loading = false;
        this.lastRefresh = Date.now();
        this.running = null;
        this.rebuild();
      }
    })();
    return this.running;
  }

  async showOlder() {
    this.more++;
    await this.refresh();
  }

  // ------------------------------------------------------------ people

  meId(): string | null {
    return identityApi(this.app)?.me()?.id ?? null;
  }

  authorOf(c: Commit): string {
    const key = commitAuthor(identityApi(this.app)?.people() ?? [], c.email, c.name);
    if (!this.names.has(key)) this.names.set(key, c.name || c.email);
    return key;
  }

  messageAuthorOf(m: { author: string; authorId?: string }): string {
    const key = messageAuthor(identityApi(this.app)?.people() ?? [], m);
    if (!this.names.has(key)) this.names.set(key, m.author);
    return key;
  }

  isMine(key: string): boolean {
    const me = this.meId();
    return (me !== null && key === me) || (this.myEmail !== "" && key === `email:${this.myEmail}`);
  }

  display(key: string): PersonDisplay {
    if (key.startsWith("email:") || key.startsWith("name:")) {
      return personDisplay(this.app, { name: this.names.get(key) ?? key.slice(key.indexOf(":") + 1) });
    }
    return personDisplay(this.app, { id: key, name: this.names.get(key) });
  }

  // ------------------------------------------------------------ feed

  /** Recomputes the items from the cache and comments (no git), then redraws. */
  rebuild() {
    const api = commentsApi(this.app);
    const pinned = new Set((api?.myOpenMentions() ?? []).map((m) => `${m.thread.id}:${m.index}`));
    const items = buildTimeline({
      commits: this.history.commits,
      threads: api?.threads() ?? [],
      authorOf: (c) => this.authorOf(c),
      messageAuthor: (m) => this.messageAuthorOf(m),
      isMine: (k) => this.isMine(k),
      batchOf: (h) => this.history.batchOf(h),
      seenMessages: (id) => this.history.seenMessages(id),
      hideMessage: (id, index) => pinned.has(`${id}:${index}`),
      versionsOf: (h) => this.history.versionsOf(h),
      since: this.history.start,
      dayOf: localDay
    });
    this.items = this.prefs.showMine ? items : items.filter((i) => !this.isMine(i.author));
    const fresh = this.items.filter((i) => i.isNew).length;
    this.ribbon.toggleClass("has-news", fresh > 0);
    this.ribbon.setAttr("aria-label", fresh ? `Activity: ${fresh} new` : "Activity: what happened");
    this.renderViews();
  }

  renderViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(ACTIVITY_VIEW_TYPE)) {
      if (leaf.view instanceof ActivityView) leaf.view.render();
    }
  }

  async markItemSeen(item: Item) {
    if (!item.isNew) return;
    if (item.kind === "comment") {
      this.history.markThreadSeen(item.threadId, item.messages[item.messages.length - 1]!.index + 1);
    } else {
      await this.history.markCommitsSeen(item.kind === "files" ? item.commits : [item.commit]);
    }
    this.rebuild();
  }

  /** "Mark as seen" on a pinned mention: ticks ✓ on it, and the conversation up to it is seen. */
  async markMentionSeen(threadId: string, index: number) {
    this.history.markThreadSeen(threadId, index + 1);
    await commentsApi(this.app)?.checkMention(threadId, index, true);
    this.rebuild();
  }

  async markAllSeen() {
    await this.history.markAllSeen(commentsApi(this.app)?.threads() ?? []);
    this.rebuild();
  }

  // ------------------------------------------------------------ the tab

  /** Shows the activity tab (one only), making it if needed. */
  async openView() {
    const { workspace } = this.app;
    const [existing, ...extra] = workspace.getLeavesOfType(ACTIVITY_VIEW_TYPE);
    for (const leaf of extra) leaf.detach();
    if (existing) {
      workspace.setActiveLeaf(existing, { focus: true });
      await workspace.revealLeaf(existing);
      return;
    }
    const leaf = workspace.getLeaf("tab");
    await leaf.setViewState({ type: ACTIVITY_VIEW_TYPE, active: true });
    await workspace.revealLeaf(leaf);
  }

  /** Re-reads settings changes made in the settings tab. */
  settingsChanged(refetch: boolean) {
    this.prefs = loadSettings(this.app);
    if (refetch) void this.refresh();
    else this.rebuild();
  }

  /** The ephemeral cache, in this plugin's folder (gitignored in team vaults). */
  private get cachePath(): string {
    const dir = this.manifest.dir ?? normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}`);
    return `${dir}/cache.json`;
  }

  private makeHistory(): History {
    const adapter = this.app.vault.adapter;
    return new History((args) => this.gitRead(args), {
      readCache: async () => ((await adapter.exists(this.cachePath)) ? adapter.read(this.cachePath) : null),
      writeCache: (data) => adapter.write(this.cachePath, data),
      load: (key, fallback) => loadLocal(this.app, key, fallback),
      save: (key, value) => this.app.saveLocalStorage(key, value)
    });
  }

  /** Throws the cache away and reads the history again (what you'd seen is kept roughly). */
  async rebuildCache() {
    if (this.running) await this.running;
    if (await this.app.vault.adapter.exists(this.cachePath)) await this.app.vault.adapter.remove(this.cachePath);
    this.history = this.makeHistory();
    await this.refresh();
  }
}
