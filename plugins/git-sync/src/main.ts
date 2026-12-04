import {
  EXPLORER_BADGES_CHANGED,
  type ExplorerDecorations,
  type GitReadResult,
  SYNC_STATE_CHANGED,
  isReadOnlyGit
} from "@oddsidian/shared";
import { identityApi } from "@oddsidian/shared/identity";
import { callPlugins, isFileListMenu, singleLeaf } from "@oddsidian/shared/obsidian";
import { FileSystemAdapter, Notice, Plugin, TFile, debounce, setIcon } from "obsidian";
import { suggestCommitMessage } from "./commit-message";
import { askCommitMessage, confirmLargeFiles, confirmModal } from "./commit-modal";
import { gitDecorations } from "./explorer";
import { FILE_STATE_LABEL, type FileSyncState, fileSyncState, localUnsynced } from "./file-state";
import { type ConflictedFile, ConflictsFound } from "./git/conflicts";
import { GitSyncError } from "./git/errors";
import { GitRepo, type OpResult, type RepairResult, type RepoState } from "./git/repo";
import type { TextVersions } from "./git/text-merge";
import { type LargeFile, LFS_SUGGEST_BYTES, largeFileProblems } from "./large-files";
import type { FileChange } from "./git/status";
import { progressText } from "./resolve/labels";
import { ConflictModeUi } from "./resolve/mode-ui";
import { ConflictSession, PushQueue } from "./resolve/session";
import { RESOLVE_VIEW_TYPE, ResolveView } from "./resolve/view";
import { DEFAULT_SETTINGS, type GitSyncSettings, GitSyncSettingTab, loadSettings, saveSettings } from "./settings";
import { GitSyncView, VIEW_TYPE } from "./view";

/** Device-local storage key of the conflict session (never in the committed data.json). */
const SESSION_KEY = "odd-git-sync:conflicts";
/** Another plugin's push waits for a running sync up to 30 s (60 × 0.5 s), then gives up. */
const BUSY_WAIT_TRIES = 60;
const BUSY_WAIT_STEP_MS = 500;

interface ExclusiveOptions {
  /** On conflicts: enter conflict mode (default) or only say the change is saved locally. */
  enterConflictMode?: boolean;
}

export default class GitSyncPlugin extends Plugin {
  override settings: GitSyncSettings = DEFAULT_SETTINGS;
  private repo!: GitRepo;
  private state: RepoState | null = null;
  private lastError: GitSyncError | null = null;
  private busy: string | null = null;
  /** True while Sync/Push/Discard/Finish asks its questions, before `exclusive` takes over (double clicks). */
  private preparing = false;
  private ribbon!: HTMLElement;
  private ribbonIcon = "";
  private badge!: HTMLElement;
  private statusBar!: HTMLElement;
  /** Last unsynced list announced to the other plugins (to only announce changes). */
  private announced = "";
  private fetchTimer: number | null = null;
  /** Counts `refresh()` calls, so an older one finishing late doesn't overwrite a newer state. */
  private refreshRun = 0;
  /** Why the last refresh couldn't read the repository, if it couldn't. */
  private refreshError: GitSyncError | null = null;
  /** The last background check for teammates' changes failed (offline…): the counts may be old. */
  private fetchFailed = false;
  /** Conflict mode: files to resolve and the choices so far. Syncing is paused while active. */
  session!: ConflictSession;
  /** Other plugins' pushes asked for during conflict mode, sent after Finish or Cancel. */
  private readonly queue = new PushQueue();
  private modeUi!: ConflictModeUi;

  override async onload() {
    const adapter = this.app.vault.adapter;
    if (!(adapter instanceof FileSystemAdapter)) {
      new Notice("Git sync works only on desktop.");
      return;
    }
    this.settings = await loadSettings(this);
    this.repo = new GitRepo({
      cwd: adapter.getBasePath(),
      gitBinary: () => this.settings.gitPath,
      author: () => this.author()
    });

    this.session = new ConflictSession({
      load: () => this.app.loadLocalStorage(SESSION_KEY) as unknown,
      save: (data) => this.app.saveLocalStorage(SESSION_KEY, data)
    });
    this.register(this.session.onChange(() => this.render()));
    this.modeUi = new ConflictModeUi(this.app, {
      open: () => void this.openResolver(),
      cancel: () => void this.cancelConflicts()
    });
    this.register(() => this.modeUi.destroy());

    this.registerView(VIEW_TYPE, (leaf) => new GitSyncView(leaf, this));
    this.registerView(RESOLVE_VIEW_TYPE, (leaf) => new ResolveView(leaf, this));
    this.addSettingTab(new GitSyncSettingTab(this.app, this));

    // The one main button (opens the resolver in conflict mode). Detailed controls live in the side panel.
    this.ribbon = this.addRibbonIcon("refresh-cw", "Sync", () =>
      this.session.active ? void this.openResolver() : void this.syncAll()
    );
    this.ribbonIcon = "refresh-cw";
    this.ribbon.addClass("odd-git-sync-ribbon");
    this.badge = this.ribbon.createSpan({ cls: "odd-git-sync-badge" });

    // Status bar: the *current file's* sync state (the bar is about the open file).
    this.statusBar = this.addStatusBarItem();
    this.statusBar.addClass("mod-clickable", "odd-git-sync-statusbar");
    this.statusBar.onclick = () => (this.session.active ? void this.openResolver() : void this.openView());

    this.addCommand({
      id: "sync",
      name: "Sync (save my changes, get teammates' changes, push)",
      callback: () => void this.syncAll()
    });
    this.addCommand({
      id: "pull",
      name: "Get teammates' changes only",
      callback: () => void this.pull()
    });
    this.addCommand({
      id: "push-file",
      name: "Push only this file",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) void this.pushFile(file.path);
        return true;
      }
    });
    this.addCommand({ id: "open-view", name: "Show sync panel", callback: () => void this.openView() });
    this.addCommand({ id: "repair", name: "Repair unfinished sync", callback: () => void this.repair() });
    this.addCommand({
      id: "resolve-conflicts",
      name: "Resolve conflicts",
      checkCallback: (checking) => {
        if (!this.session.active) return false;
        if (!checking) void this.openResolver();
        return true;
      }
    });
    this.addCommand({
      id: "cancel-conflicts",
      name: "Cancel conflict resolution (back to before syncing)",
      checkCallback: (checking) => {
        if (!this.session.active) return false;
        if (!checking) void this.cancelConflicts();
        return true;
      }
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file, source) => {
        if (!(file instanceof TFile)) return;
        if (this.session.active) {
          if (!this.session.has(file.path)) return;
          menu.addItem((item) =>
            item
              .setTitle("Resolve conflict")
              .setIcon("alert-triangle")
              .onClick(() => void this.openResolver())
          );
          return;
        }
        // Not in the file list's menu: the sync panel has Push and Discard for every file.
        if (isFileListMenu(source)) return;
        const change = this.state?.changes.find((c) => c.path === file.path);
        if (!change || change.kind === "conflicted") return;
        menu.addItem((item) =>
          item
            .setTitle("Push only this file")
            .setIcon("upload")
            .onClick(() => void this.pushFile(file.path))
        );
        menu.addItem((item) =>
          item
            .setTitle("Discard my changes")
            .setIcon("undo-2")
            .onClick(() => void this.discard(change))
        );
      })
    );

    this.registerEvent(this.app.workspace.on("file-open", () => this.renderStatusBar()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.renderStatusBar()));
    // Banners on open conflicted files.
    this.registerEvent(this.app.workspace.on("layout-change", () => this.modeUi.update(this.session, this.busyLabel)));

    const refreshSoon = debounce(() => void this.refresh(), 1000, true);
    this.registerEvent(this.app.vault.on("modify", refreshSoon));
    this.registerEvent(this.app.vault.on("create", refreshSoon));
    this.registerEvent(this.app.vault.on("delete", refreshSoon));
    this.registerEvent(this.app.vault.on("rename", refreshSoon));
    this.registerDomEvent(window, "focus", refreshSoon);

    this.app.workspace.onLayoutReady(() => {
      void this.recoverConflicts().then(async () => {
        await this.refresh();
        void this.backgroundFetch();
      });
      this.restartFetchTimer();
    });
  }

  override onunload() {
    if (this.fetchTimer !== null) window.clearInterval(this.fetchTimer);
    this.state = null;
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    callPlugins(this.app, SYNC_STATE_CHANGED);
  }

  /** Name and email saved with changes: the Odd Identity profile first, else this plugin's settings. */
  author(): { name: string; email: string } {
    const me = identityApi(this.app)?.me();
    return {
      name: me?.name || this.settings.authorName,
      email: me?.email || this.settings.authorEmail
    };
  }

  async persistSettings() {
    await saveSettings(this, this.settings);
  }

  restartFetchTimer() {
    if (this.fetchTimer !== null) window.clearInterval(this.fetchTimer);
    this.fetchTimer = null;
    const minutes = this.settings.fetchIntervalMinutes;
    if (minutes > 0) {
      this.fetchTimer = window.setInterval(() => void this.backgroundFetch(), minutes * 60_000);
      this.registerInterval(this.fetchTimer);
    }
  }

  /**
   * What git sync is doing right now ("Syncing"…), or waiting for an answer in an open window,
   * or null. The panels disable their buttons while it's set.
   */
  get busyLabel(): string | null {
    return this.busy ?? (this.preparing ? "Waiting for your answer" : null);
  }

  // ------------------------------------------------------------------ actions

  /** The main button: save everything, get teammates' changes, push. */
  async syncAll() {
    if (this.paused()) return;
    await this.prepared(async () => {
      await this.refresh();
      let message = "";
      if (this.state?.changes.length) {
        if (!(await this.okToShare(this.state.changes, "Sync anyway"))) return;
        const msg = await askCommitMessage(
          this.app,
          "Sync: describe your changes",
          suggestCommitMessage(this.state.changes)
        );
        if (msg === null) return;
        message = msg;
      }
      await this.exclusive("Syncing", () => this.repo.syncAll(message));
    });
  }

  async pull() {
    if (this.paused()) return;
    await this.prepared(async () => {
      await this.exclusive("Getting changes", () => this.repo.pull());
    });
  }

  async pushFile(path: string) {
    if (this.paused()) return;
    await this.prepared(async () => {
      await this.refresh();
      const own = this.state?.changes.filter((c) => c.path === path) ?? [];
      if (!(await this.okToShare(own, "Push anyway"))) return;
      const suggestion = own.length ? suggestCommitMessage(own) : `Edit ${path.split("/").pop()?.replace(/\.md$/, "")}`;
      const msg = await askCommitMessage(this.app, `Push “${path.split("/").pop()}”`, suggestion);
      if (msg === null) return;
      await this.exclusive("Pushing", () => this.repo.pushFile(path, msg));
    });
  }

  // ------------------------------------------------------------------ conflict mode

  /** Opens (or shows) the "Resolve conflicts" tab. */
  async openResolver() {
    const existing = this.app.workspace.getLeavesOfType(RESOLVE_VIEW_TYPE)[0];
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (!existing) await leaf.setViewState({ type: RESOLVE_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }

  private closeResolver() {
    for (const leaf of this.app.workspace.getLeavesOfType(RESOLVE_VIEW_TYPE)) leaf.detach();
  }

  /** One version of a file, for the resolver's side-by-side preview. */
  readVersion(oid: string): Promise<string> {
    return this.repo.readBlob(oid);
  }

  /** Both combined versions of a conflicted text file, for the line-by-line view. */
  textVersions(f: ConflictedFile): Promise<TextVersions | null> {
    return this.repo.textVersions(f);
  }

  /**
   * "Finish sync": saves edits made meanwhile, checks the conflicts again, combines with the
   * choices and pushes. Files that changed in the meantime come back for another look.
   */
  async finishConflicts() {
    if (!this.session.done) return;
    let needsLook = false;
    let ran = false;
    await this.prepared(async () => {
      await this.refresh();
      const changes = this.state?.changes ?? [];
      if (changes.length && !(await this.okToShare(changes, "Finish anyway"))) return;
      const message = changes.length ? suggestCommitMessage(changes) : "edits";
      ran = true;
      await this.exclusive("Finishing", async () => {
        const r = await this.repo.finishConflicts(
          message,
          (files) => this.session.reconcile(files),
          () => this.session.end()
        );
        if (!r) needsLook = true;
        return r;
      });
    });
    if (!ran) return;
    if (needsLook) {
      new Notice("Some files changed in the meantime. Please look at them again, then click Finish sync.", 10_000);
      void this.openResolver();
      return;
    }
    if (!this.session.active) {
      this.closeResolver();
      await this.sendQueued(true);
    }
  }

  /**
   * "Cancel everything": forget the choices and leave conflict mode. Git was never touched, so
   * files and saved changes are exactly as before Sync.
   */
  async cancelConflicts() {
    if (!this.session.active) return;
    // Also not while Finish sync asks its questions: it would go on with an ended session.
    if (this.busy || this.preparing) return this.notBusy();
    const ok = await confirmModal(
      this.app,
      "Stop combining?",
      "Your changes stay on this computer, not synced yet. Teammates' changes won't be downloaded. " +
        "The choices you made here are thrown away. The next Sync will ask you again.",
      "Stop combining",
      "Keep resolving"
    );
    if (!ok || !this.session.active) return;
    this.session.end();
    this.closeResolver();
    new Notice("Stopped combining. Nothing was changed; your changes are still on this computer.");
    await this.sendQueued(false);
  }

  /**
   * After Finish (`resolved`) or Cancel: send what other plugins asked to push meanwhile. After
   * Cancel the conflict is still there, so a push may hit it again: then the change stays saved
   * on this computer and goes with the next Sync (no new conflict mode out of the blue).
   */
  private async sendQueued(resolved: boolean) {
    if (!this.queue.size) return;
    await this.queue.drain((paths, message) =>
      this.exclusive("Pushing", () => this.repo.pushFiles(paths, message), { enterConflictMode: resolved })
    );
  }

  /** In conflict mode, syncing is paused: say so and show the resolver. True when paused. */
  private paused(): boolean {
    if (!this.session.active) return false;
    new Notice("Syncing is paused until the conflict is resolved: finish it or cancel it first.");
    void this.openResolver();
    return true;
  }

  private queuePush(paths: string[], message: string): Promise<boolean> {
    new Notice("Syncing is paused while you resolve a conflict. This change is saved and will be sent afterwards.");
    return this.queue.add(paths, message);
  }

  /**
   * On startup with a conflict session: cancel a "Finish" that was interrupted (Obsidian closed
   * in the middle), and drop the session if nothing clashes any more.
   */
  private async recoverConflicts() {
    if (!this.session.active) return;
    try {
      if (await this.repo.isInterrupted()) {
        await this.repo.repair();
        new Notice(
          "Git sync: finishing the conflict was interrupted. It was cancelled cleanly; your choices are kept."
        );
      }
      const files = await this.repo.detectConflicts();
      if (!files || files.length === 0) this.session.end();
      else this.session.reconcile(files);
    } catch (e) {
      console.warn("[odd-git-sync] checking the conflict session failed", e);
    }
  }

  // ------------------------------------------------------------------ public API (other Odd plugins)

  /**
   * Pushes only these files, without asking for a message (e.g. Odd Share pushes a share file
   * as soon as it changes). Resolves true when they're on the server. Waits briefly if busy.
   * In conflict mode the push waits until the conflict is finished or cancelled.
   */
  async oddPushFiles(paths: string[], message: string): Promise<boolean> {
    if (this.session.active) return this.queuePush(paths, message);
    for (let i = 0; this.busy && i < BUSY_WAIT_TRIES; i++) await sleep(BUSY_WAIT_STEP_MS);
    if (this.session.active) return this.queuePush(paths, message);
    if (this.busy) {
      this.notBusy();
      return false;
    }
    return this.exclusive("Pushing", () => this.repo.pushFiles(paths, message));
  }

  /**
   * Files with changes not on the server yet: not committed, or committed but not pushed
   * (deleted files excluded), and files waiting in conflict mode. Odd Presence tells
   * teammates. Called again after each `oddSyncStateChanged()` this plugin sends.
   */
  oddUnsyncedFiles(): string[] {
    return this.state ? [...localUnsynced(this.state).keys()].sort() : [];
  }

  /**
   * A read-only git command in the vault (log, show, rev-list…), for Odd Activity. Commands that
   * could change the repository are refused with code 2. Runs even while a sync is busy.
   */
  async oddGitRead(args: string[]): Promise<GitReadResult> {
    if (!isReadOnlyGit(args)) return { code: 2, stdout: "", stderr: `Not a read-only git command: ${args[0] ?? ""}` };
    const r = await this.repo.runReadOnly(args);
    return { code: r.code, stdout: r.stdout, stderr: r.stderr };
  }

  /** True while syncing is paused for conflict resolution. */
  oddSyncPaused(): boolean {
    return this.session.active;
  }

  /** File list badges, drawn by Odd Explorer. */
  oddExplorerBadges(): ExplorerDecorations {
    return gitDecorations(this.state);
  }

  async discard(change: FileChange) {
    if (this.paused()) return;
    await this.prepared(async () => {
      const name = change.path.split("/").pop();
      const restoring = change.kind === "deleted";
      const isNew = change.kind === "untracked" || change.kind === "added";
      const ok = await confirmModal(
        this.app,
        restoring ? `Restore “${name}”?` : `Discard your changes to “${name}”?`,
        restoring
          ? "The file comes back as it was at the last sync."
          : isNew
            ? "This new file will be deleted. This can't be undone."
            : "The file goes back to how it was at the last sync. Your edits can't be recovered.",
        restoring ? "Restore" : "Discard"
      );
      if (!ok) return;
      await this.exclusive("Discarding", async (): Promise<OpResult> => {
        await this.repo.discard(change);
        return { pulled: 0, pushed: 0, summary: restoring ? `Restored ${name}.` : `Discarded changes to ${name}.` };
      });
    });
  }

  async repair() {
    await this.prepared(async () => {
      await this.exclusive("Repairing", async (): Promise<OpResult> => {
        const r = await this.repo.repair();
        return { pulled: 0, pushed: 0, summary: repairSummary(r) };
      });
    });
  }

  clearError() {
    this.lastError = null;
    this.render();
  }

  // ------------------------------------------------------------------ internals

  /** Warns about very big files among these changes; true when there are none or you go ahead. */
  private async okToShare(changes: FileChange[], cta: string): Promise<boolean> {
    if (!this.settings.warnLargeFiles) return true;
    let big: LargeFile[];
    try {
      const paths = changes.filter((c) => c.kind !== "deleted").map((c) => c.path);
      // Files over the size limit aren't asked about: the sync itself refuses them (repo.ts).
      big = largeFileProblems(await this.repo.sizes(paths, LFS_SUGGEST_BYTES)).filter((f) => f.problem === "not-lfs");
    } catch (e) {
      console.warn("[odd-git-sync] checking file sizes failed", e);
      return true;
    }
    return big.length === 0 || confirmLargeFiles(this.app, big, cta);
  }

  private notBusy() {
    new Notice(
      this.busy
        ? `Git sync is busy (${this.busy.toLowerCase()}). Try again in a moment.`
        : "Git sync is waiting for your answer in the open window."
    );
  }

  /** Runs `fn` (questions, then `exclusive`) unless another operation is busy or asking already. */
  private async prepared(fn: () => Promise<void>) {
    if (this.busy || this.preparing) return this.notBusy();
    this.preparing = true;
    this.render();
    try {
      await fn();
    } finally {
      this.preparing = false;
      this.render();
    }
  }

  /**
   * Run one git operation at a time; show results in plain language. Resolves true when it
   * worked (a null result = nothing to report). After a push, tells the other plugins
   * (`oddPushed`, e.g. Odd Share asks the relay to publish right away). Conflicts found on the
   * way enter conflict mode.
   */
  private async exclusive(
    label: string,
    op: () => Promise<OpResult | null>,
    opts: ExclusiveOptions = {}
  ): Promise<boolean> {
    if (this.busy) {
      this.notBusy();
      return false;
    }
    this.busy = label;
    this.lastError = null;
    this.render();
    try {
      const result = await op();
      if (!result) return false;
      new Notice(result.summary);
      if (result.pushed > 0) callPlugins(this.app, "oddPushed");
      return true;
    } catch (e) {
      if (e instanceof ConflictsFound) {
        if (opts.enterConflictMode === false) {
          new Notice(
            "Git sync: a change was saved on this computer but not sent yet: the conflict has to be resolved first. " +
              "It goes with your next Sync.",
            15_000
          );
        } else {
          this.session.start(e.files);
          new Notice(`Git sync: ${e.message}`, 15_000);
          void this.openResolver();
        }
        return false;
      }
      this.lastError =
        e instanceof GitSyncError ? e : new GitSyncError(String(e), e instanceof Error ? (e.stack ?? "") : "");
      new Notice(`Git sync: ${this.lastError.message}`, 15_000);
      console.error("[odd-git-sync]", this.lastError.message, this.lastError.details);
      return false;
    } finally {
      this.busy = null;
      await this.refresh();
    }
  }

  private async backgroundFetch() {
    // Paused in conflict mode so the list doesn't change under the user; Finish fetches.
    if (this.busy || this.session.active) return;
    try {
      await this.repo.fetch();
      this.fetchFailed = false;
    } catch (e) {
      // Offline etc.: not worth a notice, only a hint in the Sync button's tooltip.
      this.fetchFailed = true;
      console.debug("[odd-git-sync] background fetch failed", e);
    }
    await this.refresh();
  }

  async refresh() {
    if (this.busy) return this.render();
    // Refreshes can overlap (file events, window focus, end of a sync): only the latest counts.
    const run = ++this.refreshRun;
    let state: RepoState | null = null;
    let error: GitSyncError | null = null;
    try {
      state = await this.repo.state();
    } catch (e) {
      error = e instanceof GitSyncError ? e : new GitSyncError(String(e));
    }
    if (run !== this.refreshRun) return;
    this.state = state;
    // Show why the file list is empty (git missing, broken repo…), without hiding a failed sync's error.
    if (error && !this.lastError) this.lastError = error;
    else if (!error && this.lastError === this.refreshError) this.lastError = null;
    this.refreshError = error;
    this.render();
  }

  private render() {
    if (this.state) this.state.conflicts = this.session.paths;
    this.renderRibbon();
    this.renderStatusBar();
    this.modeUi.update(this.session, this.busyLabel);
    this.announce();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof GitSyncView) leaf.view.setSyncData(this.state, this.lastError, this.busyLabel);
    }
    for (const leaf of this.app.workspace.getLeavesOfType(RESOLVE_VIEW_TYPE)) {
      if (leaf.view instanceof ResolveView) leaf.view.refresh();
    }
  }

  /** Tells Odd Explorer (badges) and Odd Presence (unsynced files) when something changed. */
  private announce() {
    const s = this.state;
    const sig = s ? JSON.stringify([[...localUnsynced(s)], s.incoming, this.session.active]) : "";
    if (sig === this.announced) return;
    this.announced = sig;
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    callPlugins(this.app, SYNC_STATE_CHANGED);
  }

  private setRibbonIcon(icon: string) {
    if (icon === this.ribbonIcon) return;
    this.ribbonIcon = icon;
    this.ribbon.querySelector("svg")?.remove();
    setIcon(this.ribbon, icon);
    this.ribbon.appendChild(this.badge); // in case setIcon emptied the button
  }

  private renderRibbon() {
    const s = this.state;
    const conflict = this.session.active;
    const toSync = s ? localUnsynced(s).size + s.changes.filter((c) => c.kind === "deleted").length : 0;
    const incoming = s?.incoming.length ?? 0;
    this.setRibbonIcon(conflict ? "alert-triangle" : "refresh-cw");
    this.badge.setText(!conflict && toSync ? String(toSync > 99 ? "99+" : toSync) : "");
    this.ribbon.toggleClass("is-conflict-mode", conflict);
    this.ribbon.toggleClass("is-busy", this.busy !== null && !conflict);
    this.ribbon.toggleClass("has-changes", toSync > 0);
    this.ribbon.toggleClass("has-incoming", incoming > 0 && !conflict);
    this.ribbon.toggleClass("has-error", this.lastError !== null || !!s?.needsRepair);

    let tip: string;
    if (conflict) tip = "Resolving conflicts: syncing is paused. Click to continue.";
    else if (this.busy) tip = `${this.busy}…`;
    else if (s?.needsRepair) tip = "Sync: a sync was cut off (open the sync panel to repair it)";
    else if (this.lastError) {
      // A failed refresh means git can't run here at all, not that a sync failed.
      tip =
        this.lastError === this.refreshError
          ? "Sync can't run here (open the sync panel for details)"
          : "Sync: last sync failed (open the sync panel for details)";
    } else if (!s) tip = "Sync";
    else {
      const parts: string[] = [];
      if (toSync) parts.push(`${toSync} file${toSync === 1 ? "" : "s"} to push`);
      if (incoming) parts.push(`${incoming} change${incoming === 1 ? "" : "s"} to get`);
      tip = parts.length ? `Sync: ${parts.join(", ")}` : "Sync: everything is synced";
      if (this.fetchFailed) tip += " (couldn't check for teammates' changes: maybe offline)";
    }
    this.ribbon.setAttr("aria-label", tip);
  }

  private renderStatusBar() {
    for (const k of Object.keys(FILE_STATE_LABEL) as FileSyncState[]) this.statusBar.removeClass(`is-${k}`);
    this.statusBar.removeClass("is-conflict-mode");
    this.statusBar.empty();
    if (this.session.active) {
      // In conflict mode the bar is about the conflict, whatever file is open.
      this.statusBar.addClass("is-conflict-mode");
      const total = this.session.files.length;
      this.statusBar.setText(`⚠ Resolving conflicts (${total - this.session.left}/${total})`);
      this.statusBar.setAttr(
        "aria-label",
        `${progressText(this.session.left, total)}. Syncing is paused. Click to continue.`
      );
      return;
    }
    const file = this.app.workspace.getActiveFile();
    const st = file ? fileSyncState(this.state, file.path) : null;
    if (!st) return;
    this.statusBar.addClass(`is-${st}`);
    this.statusBar.setText(FILE_STATE_LABEL[st]);
    this.statusBar.setAttr("aria-label", "This file's sync state. Click for the sync panel.");
  }

  async openView() {
    const leaf = await singleLeaf(this.app, VIEW_TYPE);
    if (!leaf) return;
    await this.app.workspace.revealLeaf(leaf);
    this.render();
  }
}

/** What Repair did, in plain words. */
function repairSummary(r: RepairResult): string {
  if (!r.repaired) return "Nothing to repair.";
  const parts = ["Repaired."];
  if (r.copies.length) {
    const names = r.copies.map((c) => `“${c.split("/").pop()}”`).join(", ");
    parts.push(
      `Your unsynced edits clashed with teammates' changes, so they were kept as ${names}, next to the teammates' version. ` +
        "Copy what you need from there, then delete the copy."
    );
  } else {
    parts.push("The unfinished sync was cancelled and your edits are kept.");
  }
  if (r.backup) parts.push("A copy of your edits is also in the vault's .trash folder.");
  return parts.join(" ");
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
