import { FileSystemAdapter, FileView, Notice, Plugin, TFile, type WorkspaceLeaf, debounce } from "obsidian";
import { askCommitMessage } from "./commit-modal";
import { GitSyncError } from "./git/errors";
import { GitRepo, type OpResult, type RepoState } from "./git/repo";
import { DEFAULT_SETTINGS, type GitSyncSettings, GitSyncSettingTab, loadSettings, saveSettings } from "./settings";
import { GitSyncView, VIEW_TYPE } from "./view";

export default class GitSyncPlugin extends Plugin {
  override settings: GitSyncSettings = DEFAULT_SETTINGS;
  private repo!: GitRepo;
  private state: RepoState | null = null;
  private lastError: GitSyncError | null = null;
  private busy: string | null = null;
  private statusBar!: HTMLElement;
  private fetchTimer: number | null = null;
  private decoratedViews = new WeakSet<FileView>();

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
      author: () => ({ name: this.settings.authorName, email: this.settings.authorEmail })
    });

    this.registerView(VIEW_TYPE, (leaf) => new GitSyncView(leaf, this));
    this.addSettingTab(new GitSyncSettingTab(this.app, this));

    this.addRibbonIcon("refresh-cw", "Git sync: get teammates' changes", () => void this.sync());
    this.addRibbonIcon("upload-cloud", "Git sync: push all my changes", () => void this.pushAll());

    this.statusBar = this.addStatusBarItem();
    this.statusBar.addClass("mod-clickable", "odd-git-sync-statusbar");
    this.statusBar.onclick = () => void this.openView();

    this.addCommand({ id: "sync", name: "Sync (get teammates' changes)", callback: () => void this.sync() });
    this.addCommand({ id: "push-all", name: "Push all my changes", callback: () => void this.pushAll() });
    this.addCommand({
      id: "push-file",
      name: "Push this page",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) void this.pushFile(file.path);
        return true;
      }
    });
    this.addCommand({ id: "open-view", name: "Show changed files", callback: () => void this.openView() });
    this.addCommand({ id: "repair", name: "Repair unfinished sync", callback: () => void this.repair() });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile)) return;
        menu.addItem((item) =>
          item
            .setTitle("Push this file")
            .setIcon("upload")
            .onClick(() => void this.pushFile(file.path))
        );
      })
    );

    // Per-page push button in each file view's header.
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => this.decorate(leaf)));

    const refreshSoon = debounce(() => void this.refresh(), 1000, true);
    this.registerEvent(this.app.vault.on("modify", refreshSoon));
    this.registerEvent(this.app.vault.on("create", refreshSoon));
    this.registerEvent(this.app.vault.on("delete", refreshSoon));
    this.registerEvent(this.app.vault.on("rename", refreshSoon));
    this.registerDomEvent(window, "focus", refreshSoon);

    this.app.workspace.onLayoutReady(() => {
      this.decorate(this.app.workspace.getMostRecentLeaf());
      void this.refresh();
      this.restartFetchTimer();
    });
  }

  override onunload() {
    if (this.fetchTimer !== null) window.clearInterval(this.fetchTimer);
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

  async sync() {
    await this.exclusive("Syncing", () => this.repo.sync());
  }

  async pushAll() {
    if (this.busy) return this.notBusy();
    const msg = await askCommitMessage(this.app, "Push all changes");
    if (msg === null) return;
    await this.exclusive("Pushing", () => this.repo.pushAll(msg));
  }

  async pushFile(path: string) {
    if (this.busy) return this.notBusy();
    const msg = await askCommitMessage(this.app, `Push “${path.split("/").pop()}”`);
    if (msg === null) return;
    await this.exclusive("Pushing", () => this.repo.pushFile(path, msg));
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

  private notBusy() {
    new Notice(`Git sync is busy (${this.busy?.toLowerCase()}). Try again in a moment.`);
  }

  /** Run one git operation at a time; show results in plain language. */
  private async exclusive(label: string, op: () => Promise<OpResult>) {
    if (this.busy) return this.notBusy();
    this.busy = label;
    this.lastError = null;
    this.render();
    try {
      const result = await op();
      new Notice(result.summary);
    } catch (e) {
      this.lastError =
        e instanceof GitSyncError ? e : new GitSyncError(String(e), e instanceof Error ? (e.stack ?? "") : "");
      new Notice(`Git sync: ${this.lastError.message}`, 15_000);
      console.error("[odd-git-sync]", this.lastError.message, this.lastError.details);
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
    const s = this.state;
    if (this.busy) this.statusBar.setText(`⇅ ${this.busy.toLowerCase()}…`);
    else if (!s) this.statusBar.setText("⇅ git?");
    else {
      const bits = [`${s.changes.length} change${s.changes.length === 1 ? "" : "s"}`];
      if (s.ahead) bits.push(`↑${s.ahead}`);
      if (s.behind) bits.push(`↓${s.behind}`);
      this.statusBar.setText(`⇅ ${bits.join(" ")}`);
    }
    this.statusBar.toggleClass("has-error", this.lastError !== null);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof GitSyncView) leaf.view.update(this.state, this.lastError, this.busy);
    }
  }

  private decorate(leaf: WorkspaceLeaf | null) {
    const view = leaf?.view;
    if (!(view instanceof FileView) || this.decoratedViews.has(view)) return;
    if (view.getViewType() === VIEW_TYPE) return;
    this.decoratedViews.add(view);
    view.addAction("upload", "Push this page", () => {
      if (view.file) void this.pushFile(view.file.path);
    });
  }

  async openView() {
    const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
    const leaf = existing ?? this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    if (!existing) await leaf.setViewState({ type: VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
    this.render();
  }
}
