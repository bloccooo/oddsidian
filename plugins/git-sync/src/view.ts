import { ItemView, type WorkspaceLeaf, setIcon } from "obsidian";
import type { GitSyncError } from "./git/errors";
import type { RepoState } from "./git/repo";
import type { ChangeKind } from "./git/status";
import type GitSyncPlugin from "./main";

export const VIEW_TYPE = "odd-git-sync-view";

const KIND_LABEL: Record<ChangeKind, [string, string]> = {
  added: ["A", "New"],
  untracked: ["A", "New"],
  modified: ["M", "Modified"],
  deleted: ["D", "Deleted"],
  renamed: ["R", "Renamed"],
  conflicted: ["!", "Conflict"]
};

export class GitSyncView extends ItemView {
  private state: RepoState | null = null;
  private error: GitSyncError | null = null;
  private busy: string | null = null;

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
    return "git-branch";
  }

  override async onOpen() {
    this.render();
  }

  update(state: RepoState | null, error: GitSyncError | null, busy: string | null) {
    this.state = state;
    this.error = error;
    this.busy = busy;
    this.render();
  }

  private render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("odd-git-sync-view");

    const actions = root.createDiv({ cls: "odd-git-sync-actions" });
    const button = (icon: string, label: string, onClick: () => void, cta = false) => {
      const b = actions.createEl("button", { cls: cta ? "mod-cta" : "" });
      setIcon(b.createSpan(), icon);
      b.createSpan({ text: label });
      b.disabled = this.busy !== null;
      b.onclick = onClick;
    };
    button("refresh-cw", "Sync", () => void this.plugin.sync());
    button("upload-cloud", "Push all", () => void this.plugin.pushAll(), true);

    const status = root.createDiv({ cls: "odd-git-sync-status" });
    if (this.busy) {
      status.createSpan({ text: `${this.busy}…`, cls: "odd-git-sync-busy" });
    } else if (this.state) {
      const { ahead, behind, changes } = this.state;
      const parts = [`${changes.length} uncommitted`];
      if (ahead) parts.push(`${ahead} to push`);
      if (behind) parts.push(`${behind} to pull`);
      status.setText(parts.join(" · "));
    }

    if (this.error) {
      const box = root.createDiv({ cls: "odd-git-sync-error" });
      box.createDiv({ text: this.error.message });
      if (this.error.details) {
        const d = box.createEl("details");
        d.createEl("summary", { text: "Details" });
        d.createEl("pre", { text: this.error.details.trim() });
      }
      const dismiss = box.createEl("button", { text: "Dismiss", cls: "mod-muted" });
      dismiss.onclick = () => this.plugin.clearError();
    }

    const changes = this.state?.changes ?? [];
    if (changes.length === 0) {
      root.createDiv({ cls: "odd-git-sync-empty", text: this.state ? "No uncommitted changes." : "Loading…" });
      return;
    }
    const list = root.createDiv({ cls: "odd-git-sync-list" });
    for (const c of changes) {
      const [letter, title] = KIND_LABEL[c.kind];
      const row = list.createDiv({ cls: `odd-git-sync-row is-${c.kind}` });
      row.createSpan({ cls: "odd-git-sync-kind", text: letter, attr: { "aria-label": title } });
      const name = row.createSpan({ cls: "odd-git-sync-path", text: c.path });
      if (c.from) name.setAttr("aria-label", `from ${c.from}`);
      row.onclick = () => {
        if (c.kind !== "deleted") void this.app.workspace.openLinkText(c.path, "", false);
      };
      const push = row.createSpan({
        cls: "odd-git-sync-row-push clickable-icon",
        attr: { "aria-label": "Push this file" }
      });
      setIcon(push, "upload");
      push.onclick = (e) => {
        e.stopPropagation();
        void this.plugin.pushFile(c.path);
      };
    }
  }
}
