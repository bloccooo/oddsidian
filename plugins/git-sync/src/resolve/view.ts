// The "Resolve conflicts" tab: one row per conflicted file on the left, the chosen file on the
// right with a plain explanation and its choices. Nothing is sent until "Finish sync".
import { ItemView, type WorkspaceLeaf, setIcon } from "obsidian";
import type { Resolution } from "../git/conflicts";
import type GitSyncPlugin from "../main";
import { choiceSummary, explain, options, progressText, recheckText, theirsLabel } from "./labels";
import type { SessionFile } from "./session";

export const RESOLVE_VIEW_TYPE = "odd-git-sync-resolve";

/** Longest text shown per side; the rest is cut (the whole file is still kept as chosen). */
const PREVIEW_CHARS = 20_000;

export class ResolveView extends ItemView {
  private selected: string | null = null;
  /** Versions already read from git, by blob id. */
  private readonly texts = new Map<string, Promise<string>>();

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: GitSyncPlugin
  ) {
    super(leaf);
  }

  getViewType() {
    return RESOLVE_VIEW_TYPE;
  }
  getDisplayText() {
    return "Resolve conflicts";
  }
  override getIcon() {
    return "alert-triangle";
  }

  override async onOpen() {
    this.refresh();
  }

  refresh() {
    const root = this.contentEl;
    root.empty();
    root.addClass("odd-git-sync-resolve");
    const session = this.plugin.session;
    const busy = this.plugin.busyLabel;

    if (!session.active) {
      const empty = root.createDiv({ cls: "odd-conflict-empty" });
      empty.createEl("p", { text: "No conflicts to resolve. Syncing works as usual again." });
      empty.createEl("button", { text: "Close" }).onclick = () => this.leaf.detach();
      return;
    }

    const files = session.files;
    if (!this.selected || !session.has(this.selected)) {
      this.selected = (files.find((f) => !f.choice) ?? files[0])?.path ?? null;
    }

    // ---- header: what's going on, progress, the two ways out
    const header = root.createDiv({ cls: "odd-conflict-header" });
    setIcon(header.createSpan({ cls: "odd-conflict-header-icon" }), "alert-triangle");
    const titles = header.createDiv({ cls: "odd-conflict-header-titles" });
    titles.createDiv({ cls: "odd-conflict-header-title", text: `Combining your changes with ${session.teammates}'s` });
    titles.createDiv({
      cls: "odd-conflict-header-progress",
      text: busy ? `${busy}…` : progressText(session.left, files.length)
    });
    const actions = header.createDiv({ cls: "odd-conflict-header-actions" });
    const finish = actions.createEl("button", { text: "Finish sync", cls: "mod-cta" });
    finish.disabled = !session.done || busy !== null;
    finish.setAttr(
      "aria-label",
      session.done ? "Save your choices, combine and push" : "Choose a version for every file first"
    );
    finish.onclick = () => void this.plugin.finishConflicts();
    const cancel = actions.createEl("button", { text: "Cancel everything", cls: "mod-warning" });
    cancel.disabled = busy !== null;
    cancel.onclick = () => void this.plugin.cancelConflicts();

    root.createEl("p", {
      cls: "odd-conflict-intro",
      text:
        `You and ${session.teammates} changed the same files at the same time. For each file, choose ` +
        "which version to keep. Nothing is sent until you click Finish sync, and syncing is paused until then."
    });

    // ---- body: file list + the selected file
    const body = root.createDiv({ cls: "odd-conflict-body" });
    const list = body.createDiv({ cls: "odd-conflict-list" });
    for (const f of files) {
      const row = list.createDiv({
        cls: `odd-conflict-row${f.path === this.selected ? " is-selected" : ""}${f.choice ? " is-chosen" : ""}`
      });
      setIcon(row.createSpan({ cls: "odd-conflict-row-icon" }), f.choice ? "check-circle-2" : "alert-circle");
      const text = row.createDiv({ cls: "odd-conflict-row-text" });
      text.createDiv({ cls: "odd-conflict-row-name", text: f.path.split("/").pop() ?? f.path });
      text.createDiv({ cls: "odd-conflict-row-status", text: choiceSummary(f) });
      row.setAttr("aria-label", f.path);
      row.onclick = () => {
        this.selected = f.path;
        this.refresh();
      };
    }

    const selected = files.find((f) => f.path === this.selected);
    if (selected) this.renderFile(body.createDiv({ cls: "odd-conflict-detail" }), selected, busy !== null);
  }

  private renderFile(el: HTMLElement, f: SessionFile, busy: boolean) {
    el.createDiv({ cls: "odd-conflict-detail-path", text: f.path });
    el.createDiv({ cls: "odd-conflict-detail-explain", text: explain(f) });
    const recheck = recheckText(f);
    if (recheck) el.createDiv({ cls: "odd-conflict-recheck", text: recheck });

    const choices = el.createDiv({ cls: "odd-conflict-choices" });
    for (const o of options(f)) {
      const picked = sameChoice(f.choice, o.choice);
      const b = choices.createEl("button", { cls: `odd-conflict-choice${picked ? " is-picked" : ""}` });
      if (picked) setIcon(b.createSpan({ cls: "odd-conflict-choice-check" }), "check");
      b.createSpan({ cls: "odd-conflict-choice-label", text: o.label });
      b.createSpan({ cls: "odd-conflict-choice-hint", text: o.hint });
      b.disabled = busy;
      b.onclick = () => {
        this.plugin.session.choose(f.path, picked ? null : o.choice);
        // Move on to the next file still to choose.
        const next = this.plugin.session.files.find((x) => !x.choice);
        if (!picked && next) this.selected = next.path;
        this.refresh();
      };
    }

    this.renderPreview(el.createDiv({ cls: "odd-conflict-preview" }), f);
  }

  /** Both versions side by side (text), or a short note (canvas, images, other files). */
  private renderPreview(el: HTMLElement, f: SessionFile) {
    if (f.kind !== "text") {
      el.createDiv({
        cls: "odd-conflict-preview-note",
        text:
          f.kind === "canvas"
            ? "Canvases can't be compared here yet: choose which whole canvas to keep."
            : "This kind of file can't be shown here: choose which whole file to keep."
      });
      return;
    }
    for (const [title, oid] of [
      ["Yours", f.ours],
      [theirsLabel(f), f.theirs]
    ] as const) {
      const col = el.createDiv({ cls: "odd-conflict-preview-col" });
      col.createDiv({ cls: "odd-conflict-preview-title", text: title });
      const pre = col.createEl("pre", { cls: "odd-conflict-preview-text" });
      if (!oid) {
        pre.addClass("is-deleted");
        pre.setText("(deleted)");
        continue;
      }
      pre.setText("Loading…");
      void this.text(oid).then(
        (t) => pre.setText(t.length > PREVIEW_CHARS ? `${t.slice(0, PREVIEW_CHARS)}\n…` : t),
        () => pre.setText("(couldn't read this version)")
      );
    }
  }

  private text(oid: string): Promise<string> {
    let p = this.texts.get(oid);
    if (!p) {
      p = this.plugin.readVersion(oid);
      this.texts.set(oid, p);
    }
    return p;
  }
}

function sameChoice(a: Resolution | null, b: Resolution): boolean {
  return !!a && a.pick === b.pick;
}
