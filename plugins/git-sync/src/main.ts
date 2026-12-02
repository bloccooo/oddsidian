import {
  EXPLORER_BADGES_CHANGED,
  type ExplorerDecorations,
  type GitReadResult,
  SYNC_STATE_CHANGED,
  isReadOnlyGit
} from "@oddsidian/shared";
import { identityApi } from "@oddsidian/shared/identity";
import { callPlugins, singleLeaf } from "@oddsidian/shared/obsidian";
import { FileSystemAdapter, Notice, Plugin, TFile, debounce } from "obsidian";
import { suggestCommitMessage } from "./commit-message";
import { askCommitMessage, confirmLargeFiles, confirmModal } from "./commit-modal";
import { gitDecorations } from "./explorer";
import { FILE_STATE_LABEL, type FileSyncState, fileSyncState, localUnsynced } from "./file-state";
import { GitSyncError } from "./git/errors";
import { GitRepo, type OpResult, type RepoState } from "./git/repo";
import { type LargeFile, LFS_SUGGEST_BYTES, largeFileProblems } from "./large-files";
import type { FileChange } from "./git/status";
import { DEFAULT_SETTINGS, type GitSyncSettings, GitSyncSettingTab, loadSettings, saveSettings } from "./settings";
import { GitSyncView, VIEW_TYPE } from "./view";

export default class GitSyncPlugin extends Plugin {
  override settings: GitSyncSettings = DEFAULT_SETTINGS;
  private repo!: GitRepo;
  private state: RepoState | null = null;
  private lastError: GitSyncError | null = null;
  private busy: string | null = null;
  private ribbon!: HTMLElement;
  private badge!: HTMLElement;
  private statusBar!: HTMLElement;
  /** Last unsynced list announced to the other plugins (to only announce changes). */
  private announced = "";
  private fetchTimer: number | null = null;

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

    this.registerView(VIEW_TYPE, (leaf) => new GitSyncView(leaf, this));
    this.addSettingTab(new GitSyncSettingTab(this.app, this));

    // The one main button. Detailed controls live in the side panel.
    this.ribbon = this.addRibbonIcon("refresh-cw", "Sync", () => void this.syncAll());
    this.ribbon.addClass("odd-git-sync-ribbon");
    this.badge = this.ribbon.createSpan({ cls: "odd-git-sync-badge" });

    // Status bar: the *current file's* sync state (the bar is about the open file).
    this.statusBar = this.addStatusBarItem();
    this.statusBar.addClass("mod-clickable", "odd-git-sync-statusbar");
    this.statusBar.onclick = () => void this.openView();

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

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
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

    const refreshSoon = debounce(() => void this.refresh(), 1000, true);
    this.registerEvent(this.app.vault.on("modify", refreshSoon));
    this.registerEvent(this.app.vault.on("create", refreshSoon));
    this.registerEvent(this.app.vault.on("delete", refreshSoon));
    this.registerEvent(this.app.vault.on("rename", refreshSoon));
    this.registerDomEvent(window, "focus", refreshSoon);

    this.app.workspace.onLayoutReady(() => {
      void this.refresh();
      void this.backgroundFetch();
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

  // ------------------------------------------------------------------ actions

  /** The main button: save everything, get teammates' changes, push. */
  async syncAll() {
    if (this.busy) return this.notBusy();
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
  }

  async pull() {
    await this.exclusive("Getting changes", () => this.repo.pull());
  }

  async pushFile(path: string) {
    if (this.busy) return this.notBusy();
    await this.refresh();
    const own = this.state?.changes.filter((c) => c.path === path) ?? [];
    if (!(await this.okToShare(own, "Push anyway"))) return;
    const suggestion = own.length ? suggestCommitMessage(own) : `Edit ${path.split("/").pop()?.replace(/\.md$/, "")}`;
    const msg = await askCommitMessage(this.app, `Push “${path.split("/").pop()}”`, suggestion);
    if (msg === null) return;
    await this.exclusive("Pushing", () => this.repo.pushFile(path, msg));
  }

  // ------------------------------------------------------------------ public API (other Odd plugins)

  /**
   * Pushes only these files, without asking for a message (e.g. Odd Share pushes a share file
   * as soon as it changes). Resolves true when they're on the server. Waits briefly if busy.
   */
  async oddPushFiles(paths: string[], message: string): Promise<boolean> {
    for (let i = 0; this.busy && i < 60; i++) await sleep(500);
    if (this.busy) {
      this.notBusy();
      return false;
    }
    return this.exclusive("Pushing", () => this.repo.pushFiles(paths, message));
  }

  /**
   * Files with changes not on the server yet: not committed, or committed but not pushed
   * (deleted files excluded). Odd Presence tells teammates. Called again after each
   * `oddSyncStateChanged()` this plugin sends.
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
    const r = await this.repo.run(args);
    return { code: r.code, stdout: r.stdout, stderr: r.stderr };
  }

  /** File list badges, drawn by Odd Explorer. */
  oddExplorerBadges(): ExplorerDecorations {
    return gitDecorations(this.state);
  }

  async discard(change: FileChange) {
    if (this.busy) return this.notBusy();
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
  }

  async repair() {
    await this.exclusive("Repairing", async (): Promise<OpResult> => {
      const did = await this.repo.repair();
      return {
        pulled: 0,
        pushed: 0,
        summary: did ? "Cancelled the unfinished operation. Your files are intact." : "Nothing to repair."
      };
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
      big = largeFileProblems(await this.repo.sizes(paths, LFS_SUGGEST_BYTES));
    } catch (e) {
      console.warn("[odd-git-sync] checking file sizes failed", e);
      return true;
    }
    return big.length === 0 || confirmLargeFiles(this.app, big, cta);
  }

  private notBusy() {
    new Notice(`Git sync is busy (${this.busy?.toLowerCase()}). Try again in a moment.`);
  }

  /**
   * Run one git operation at a time; show results in plain language. Resolves true when it
   * worked. After a push, tells the other plugins (`oddPushed`, e.g. Odd Share asks the relay
   * to publish right away).
   */
  private async exclusive(label: string, op: () => Promise<OpResult>): Promise<boolean> {
    if (this.busy) {
      this.notBusy();
      return false;
    }
    this.busy = label;
    this.lastError = null;
    this.render();
    try {
      const result = await op();
      new Notice(result.summary);
      if (result.pushed > 0) callPlugins(this.app, "oddPushed");
      return true;
    } catch (e) {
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
    if (this.busy) return;
    try {
      await this.repo.fetch();
    } catch {
      // Offline etc. Not worth bothering anyone about.
    }
    await this.refresh();
  }

  async refresh() {
    if (this.busy) return this.render();
    try {
      this.state = await this.repo.state();
    } catch {
      this.state = null;
    }
    this.render();
  }

  private render() {
    this.renderRibbon();
    this.renderStatusBar();
    this.announce();
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof GitSyncView) leaf.view.setSyncData(this.state, this.lastError, this.busy);
    }
  }

  /** Tells Odd Explorer (badges) and Odd Presence (unsynced files) when something changed. */
  private announce() {
    const s = this.state;
    const sig = s ? JSON.stringify([[...localUnsynced(s)], s.incoming]) : "";
    if (sig === this.announced) return;
    this.announced = sig;
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    callPlugins(this.app, SYNC_STATE_CHANGED);
  }

  private renderRibbon() {
    const s = this.state;
    const toSync = s ? localUnsynced(s).size + s.changes.filter((c) => c.kind === "deleted").length : 0;
    const incoming = s?.incoming.length ?? 0;
    this.badge.setText(toSync ? String(toSync > 99 ? "99+" : toSync) : "");
    this.ribbon.toggleClass("is-busy", this.busy !== null);
    this.ribbon.toggleClass("has-changes", toSync > 0);
    this.ribbon.toggleClass("has-incoming", incoming > 0);
    this.ribbon.toggleClass("has-error", this.lastError !== null);

    let tip: string;
    if (this.busy) tip = `${this.busy}…`;
    else if (this.lastError) tip = "Sync: last sync failed (open the sync panel for details)";
    else if (!s) tip = "Sync";
    else {
      const parts: string[] = [];
      if (toSync) parts.push(`${toSync} file${toSync === 1 ? "" : "s"} to push`);
      if (incoming) parts.push(`${incoming} change${incoming === 1 ? "" : "s"} to get`);
      tip = parts.length ? `Sync: ${parts.join(", ")}` : "Sync: everything is synced";
    }
    this.ribbon.setAttr("aria-label", tip);
  }

  private renderStatusBar() {
    const file = this.app.workspace.getActiveFile();
    const st = file ? fileSyncState(this.state, file.path) : null;
    for (const k of Object.keys(FILE_STATE_LABEL) as FileSyncState[]) this.statusBar.removeClass(`is-${k}`);
    this.statusBar.empty();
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

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
