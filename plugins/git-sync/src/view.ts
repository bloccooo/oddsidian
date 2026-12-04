import { ItemView, type WorkspaceLeaf, setIcon } from "obsidian";
import type { GitSyncError } from "./git/errors";
import type { RepoState } from "./git/repo";
import type { ChangeKind, FileChange } from "./git/status";
import { isSettingsPath, settingsLabel } from "@oddsidian/shared";
import type GitSyncPlugin from "./main";
import { choiceSummary, progressText } from "./resolve/labels";

export const VIEW_TYPE = "odd-git-sync-view";

const KIND_LABEL: Record<ChangeKind, [string, string]> = {
  added: ["A", "New file"],
  untracked: ["A", "New file"],
  modified: ["M", "Modified"],
  deleted: ["D", "Deleted"],
  renamed: ["R", "Renamed"],
  conflicted: ["!", "Conflict"]
};

/** Right-sidebar panel: the detailed controls (per-file push/discard, pull only). */
export class GitSyncView extends ItemView {
  private repoState: RepoState | null = null;
  private syncError: GitSyncError | null = null;
  private busyLabel: string | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: GitSyncPlugin
  ) {
    super(leaf);
  }

  getViewType() {
    return VIEW_TYPE;
  }
  getDisplayText() {
    return "Git sync";
  }
  override getIcon() {
    return "refresh-cw";
  }

  override async onOpen() {
    this.renderPanel();
  }

  setSyncData(state: RepoState | null, error: GitSyncError | null, busy: string | null) {
    this.repoState = state;
    this.syncError = error;
    this.busyLabel = busy;
    this.renderPanel();
  }

  private renderPanel() {
    const root = this.contentEl;
    root.empty();
    root.addClass("odd-git-sync-view");
    if (this.plugin.session.active) {
      this.renderConflictPanel(root);
      return;
    }

    // ---- actions
    const actions = root.createDiv({ cls: "odd-git-sync-actions" });
    const button = (icon: string, label: string, tooltip: string, onClick: () => void, cta = false) => {
      const b = actions.createEl("button", { cls: cta ? "mod-cta" : "", attr: { "aria-label": tooltip } });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.disabled = this.busyLabel !== null;
      b.onclick = onClick;
    };
    button(
      "refresh-cw",
      "Sync",
      "Save my changes, get teammates' changes, push",
      () => void this.plugin.syncAll(),
      true
    );
    button(
      "download",
      "Get changes",
      "Only get teammates' changes (keeps yours unsynced)",
      () => void this.plugin.pull()
    );

    // ---- summary
    const summary = root.createDiv({ cls: "odd-git-sync-summary" });
    if (this.busyLabel) {
      summary.createSpan({ text: `${this.busyLabel}…`, cls: "odd-git-sync-busy" });
    } else if (this.repoState) {
      const { changes, unpushed, incoming } = this.repoState;
      if (!changes.length && !unpushed.length && !incoming.length) {
        summary.addClass("is-synced");
        summary.setText("✓ Everything is synced");
      } else {
        const parts: string[] = [];
        if (changes.length) parts.push(`${changes.length} not synced`);
        if (unpushed.length) parts.push(`${unpushed.length} not pushed`);
        if (incoming.length) parts.push(`${incoming.length} to get from teammates`);
        summary.setText(parts.join(" · "));
      }
    } else if (this.syncError) {
      // The repository couldn't be read (git missing, not a git folder…): not loading any more.
      summary.setText("Sync can't run right now: see below.");
    } else {
      summary.setText("Loading…");
    }

    // ---- error
    if (this.syncError) {
      const box = root.createDiv({ cls: "odd-git-sync-error" });
      box.createDiv({ text: this.syncError.message });
      if (this.syncError.details) {
        const d = box.createEl("details");
        d.createEl("summary", { text: "Details" });
        d.createEl("pre", { text: this.syncError.details.trim() });
      }
      const dismiss = box.createEl("button", { text: "Dismiss", cls: "mod-muted" });
      dismiss.onclick = () => this.plugin.clearError();
    }

    if (!this.repoState) return;
    if (this.repoState.needsRepair) this.renderRepair(root);
    const { changes, unpushed, incoming } = this.repoState;

    // ---- uncommitted changes: notes/files first, hidden vault settings separately
    const content = changes.filter((c) => !isSettingsPath(c.path));
    const settings = changes.filter((c) => isSettingsPath(c.path));
    if (content.length) {
      const list = this.oddSection(root, "Your changes");
      for (const c of content) this.changeRow(list, c);
    }
    if (settings.length) {
      const list = this.oddSection(
        root,
        "Vault settings",
        "Hidden files shared with the whole team. Discard if you changed something by accident."
      );
      for (const c of settings) this.changeRow(list, c);
    }

    // ---- committed, not pushed
    if (unpushed.length) {
      const list = this.oddSection(root, "Saved, not pushed yet", "Sync will push these.");
      for (const p of unpushed) this.simpleRow(list, p, "↑", "is-unpushed");
    }

    // ---- teammates' changes
    if (incoming.length) {
      const list = this.oddSection(root, "From teammates", "Sync or Get changes will bring these in.");
      for (const p of incoming) this.simpleRow(list, p, "↓", "is-incoming");
    }
  }

  /** A sync was cut off halfway (Obsidian closed, git stopped…): syncing waits for Repair. */
  private renderRepair(root: HTMLElement) {
    const box = root.createDiv({ cls: "odd-git-sync-error" });
    box.createDiv({
      text: "A sync was cut off before it finished. Syncing is stopped until it's repaired. Repair keeps your edits."
    });
    const repair = box.createEl("button", { text: "Repair", cls: "mod-cta" });
    repair.disabled = this.busyLabel !== null;
    repair.onclick = () => void this.plugin.repair();
  }

  /** Conflict mode replaces the whole panel: the conflict, its files, and the two ways out. */
  private renderConflictPanel(root: HTMLElement) {
    const session = this.plugin.session;
    const box = root.createDiv({ cls: "odd-conflict-panel" });
    const title = box.createDiv({ cls: "odd-conflict-panel-title" });
    setIcon(title.createSpan(), "alert-triangle");
    title.createSpan({ text: "Resolving conflicts" });
    box.createDiv({
      text: `You and ${session.teammates} changed the same files. Syncing is paused until you finish or cancel.`
    });
    box.createDiv({
      cls: "odd-conflict-panel-progress",
      text: this.busyLabel ? `${this.busyLabel}…` : progressText(session.left, session.files.length)
    });
    const actions = box.createDiv({ cls: "odd-git-sync-actions" });
    const open = actions.createEl("button", { text: session.done ? "Finish" : "Continue", cls: "mod-cta" });
    open.onclick = () => void this.plugin.openResolver();
    const cancel = actions.createEl("button", { text: "Cancel everything" });
    cancel.disabled = this.busyLabel !== null;
    cancel.onclick = () => void this.plugin.cancelConflicts();

    const list = this.oddSection(root, "Files to choose", "Click a file to choose which version to keep.");
    for (const f of session.files) {
      const row = list.createDiv({ cls: `odd-git-sync-row ${f.choice ? "is-chosen" : "is-conflicted"}` });
      row.createSpan({ cls: "odd-git-sync-kind", text: f.choice ? "✓" : "!" });
      this.pathLabel(row, f.path);
      row.createSpan({ cls: "odd-conflict-panel-status", text: choiceSummary(f) });
      row.onclick = () => void this.plugin.openResolver();
    }
  }

  private oddSection(root: HTMLElement, title: string, hint?: string) {
    const s = root.createDiv({ cls: "odd-git-sync-section" });
    s.createDiv({ cls: "odd-git-sync-section-title", text: title });
    if (hint) s.createDiv({ cls: "odd-git-sync-section-hint", text: hint });
    return s.createDiv({ cls: "odd-git-sync-list" });
  }

  private openVaultPath(path: string) {
    // Teammates' new files don't exist locally yet: opening them would create an empty note.
    const file = this.app.vault.getFileByPath(path);
    if (file) void this.app.workspace.getLeaf(false).openFile(file);
  }

  private changeRow(list: HTMLElement, c: FileChange) {
    const [letter, title] = KIND_LABEL[c.kind];
    const row = list.createDiv({ cls: `odd-git-sync-row is-${c.kind}` });
    row.createSpan({ cls: "odd-git-sync-kind", text: letter, attr: { "aria-label": title } });
    const name = this.pathLabel(row, c.path);
    if (c.from) name.setAttr("aria-label", `Renamed from ${c.from}`);
    if (c.kind !== "deleted" && !isSettingsPath(c.path)) row.onclick = () => this.openVaultPath(c.path);
    if (c.kind === "conflicted") return;

    const icon = (iconName: string, label: string, onClick: () => void) => {
      const el = row.createSpan({ cls: "odd-git-sync-row-action clickable-icon", attr: { "aria-label": label } });
      setIcon(el, iconName);
      el.onclick = (e) => {
        e.stopPropagation();
        if (!this.busyLabel) onClick();
      };
    };
    icon(
      "undo-2",
      c.kind === "deleted" ? "Restore this file" : "Discard my changes",
      () => void this.plugin.discard(c)
    );
    icon("upload", "Push only this file", () => void this.plugin.pushFile(c.path));
  }

  private simpleRow(list: HTMLElement, path: string, mark: string, cls: string) {
    const row = list.createDiv({ cls: `odd-git-sync-row ${cls}` });
    row.createSpan({ cls: "odd-git-sync-kind", text: mark });
    this.pathLabel(row, path);
    if (!isSettingsPath(path)) row.onclick = () => this.openVaultPath(path);
  }

  /** File name, or a readable name + the real path in small text for hidden settings files. */
  private pathLabel(row: HTMLElement, path: string): HTMLElement {
    const label = settingsLabel(path);
    if (!label) return row.createSpan({ cls: "odd-git-sync-path", text: path });
    const wrap = row.createSpan({ cls: "odd-git-sync-path is-settings" });
    wrap.createSpan({ text: label });
    wrap.createSpan({ cls: "odd-git-sync-subpath", text: path });
    return wrap;
  }
}
