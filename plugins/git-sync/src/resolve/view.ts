// The "Resolve conflicts" tab: one row per conflicted file on the left, the chosen file on the
// right with a plain explanation and its choices. Text files changed on both sides also get the
// line-by-line view. Nothing is sent until "Finish sync".
//
// The plugin calls refresh() on every change (session, sync state, file saves). Everything is
// redrawn except the line-by-line editor, which stays as long as the same file (same versions)
// is shown, so typing, cursor and scroll position survive.
import { ItemView, Notice, type WorkspaceLeaf, setIcon } from "obsidian";
import type { Resolution } from "../git/conflicts";
import type { TextVersions } from "../git/text-merge";
import type GitSyncPlugin from "../main";
import { resultProblem } from "./check";
import { choiceSummary, explain, options, progressText, recheckText, theirsLabel } from "./labels";
import type { SessionFile } from "./session";
import { TextMergeEditor } from "./text-merge-view";

export const RESOLVE_VIEW_TYPE = "odd-git-sync-resolve";

/** Longest text shown per side in the simple preview; the rest is cut (the whole file is kept). */
const PREVIEW_CHARS = 20_000;
/** Bigger text files only get whole-file choices. */
const LINE_BY_LINE_MAX_CHARS = 2_000_000;
/** Edits are saved this long after the last keystroke. */
const DRAFT_DELAY = 300;

interface Skeleton {
  header: HTMLElement;
  intro: HTMLElement;
  list: HTMLElement;
  detail: HTMLElement;
  detailTop: HTMLElement;
  editorHost: HTMLElement;
}

interface EditorSlot {
  /** path + the three versions: a new key = a new editor. */
  key: string;
  path: string;
  editor: TextMergeEditor | null;
  versions: TextVersions | null;
  /** Still reading/merging the versions. */
  loading: boolean;
  /** Couldn't be merged as text: show the simple preview instead. */
  failed: boolean;
}

export class ResolveView extends ItemView {
  private selected: string | null = null;
  /** Versions already read from git, by blob id. */
  private readonly texts = new Map<string, Promise<string>>();
  private readonly merged = new Map<string, Promise<TextVersions | null>>();
  private skeleton: Skeleton | null = null;
  private slot: EditorSlot | null = null;
  private draftTimer: number | null = null;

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

  override async onClose() {
    this.dropEditor();
  }

  refresh() {
    const session = this.plugin.session;
    const busy = this.plugin.busyLabel;

    if (!session.active) {
      this.dropEditor();
      this.skeleton = null;
      const root = this.contentEl;
      root.empty();
      root.addClass("odd-git-sync-resolve");
      const empty = root.createDiv({ cls: "odd-conflict-empty" });
      empty.createEl("p", { text: "No conflicts to resolve. Syncing works as usual again." });
      empty.createEl("button", { text: "Close" }).onclick = () => this.leaf.detach();
      return;
    }

    const files = session.files;
    if (!this.selected || !session.has(this.selected)) {
      this.selected = (files.find((f) => !f.choice) ?? files[0])?.path ?? null;
    }
    const sk = this.ensureSkeleton();

    // ---- header: what's going on, progress, the two ways out
    const header = sk.header;
    header.empty();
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
    finish.onclick = () => {
      this.flushDraft();
      void this.plugin.finishConflicts();
    };
    const cancel = actions.createEl("button", { text: "Cancel everything", cls: "mod-warning" });
    cancel.disabled = busy !== null;
    cancel.onclick = () => void this.plugin.cancelConflicts();

    sk.intro.setText(
      `You and ${session.teammates} changed the same files at the same time. For each file, choose ` +
        "which version to keep. Nothing is sent until you click Finish sync, and syncing is paused until then."
    );

    // ---- file list
    sk.list.empty();
    for (const f of files) {
      const row = sk.list.createDiv({
        cls: `odd-conflict-row${f.path === this.selected ? " is-selected" : ""}${f.choice ? " is-chosen" : ""}`
      });
      setIcon(row.createSpan({ cls: "odd-conflict-row-icon" }), f.choice ? "check-circle-2" : "alert-circle");
      const text = row.createDiv({ cls: "odd-conflict-row-text" });
      text.createDiv({ cls: "odd-conflict-row-name", text: f.path.split("/").pop() ?? f.path });
      text.createDiv({ cls: "odd-conflict-row-status", text: choiceSummary(f) });
      row.setAttr("aria-label", f.path);
      row.onclick = () => {
        this.flushDraft();
        this.selected = f.path;
        this.refresh();
      };
    }

    // ---- the selected file
    const selected = files.find((f) => f.path === this.selected);
    sk.detailTop.empty();
    if (!selected) {
      this.dropEditor();
      sk.editorHost.empty();
      return;
    }
    this.renderFile(sk.detailTop, selected, busy !== null);
    if (lineByLine(selected)) {
      this.ensureEditor(sk.editorHost, selected);
    } else {
      this.dropEditor();
      sk.editorHost.empty();
      this.renderPreview(sk.editorHost, selected);
    }
  }

  private ensureSkeleton(): Skeleton {
    if (this.skeleton) return this.skeleton;
    const root = this.contentEl;
    root.empty();
    root.addClass("odd-git-sync-resolve");
    const header = root.createDiv({ cls: "odd-conflict-header" });
    const intro = root.createEl("p", { cls: "odd-conflict-intro" });
    const body = root.createDiv({ cls: "odd-conflict-body" });
    const list = body.createDiv({ cls: "odd-conflict-list" });
    const detail = body.createDiv({ cls: "odd-conflict-detail" });
    const detailTop = detail.createDiv({ cls: "odd-conflict-detail-top" });
    const editorHost = detail.createDiv({ cls: "odd-conflict-editor-host" });
    this.skeleton = { header, intro, list, detail, detailTop, editorHost };
    return this.skeleton;
  }

  private renderFile(el: HTMLElement, f: SessionFile, busy: boolean) {
    el.createDiv({ cls: "odd-conflict-detail-path", text: f.path });
    el.createDiv({ cls: "odd-conflict-detail-explain", text: explain(f) });
    const recheck = recheckText(f);
    if (recheck) el.createDiv({ cls: "odd-conflict-recheck", text: recheck });

    const byLine = lineByLine(f) && !this.slotFailed(f);
    if (byLine) el.createDiv({ cls: "odd-conflict-section-title", text: "Keep a whole version" });
    const choices = el.createDiv({ cls: "odd-conflict-choices" });
    for (const o of options(f)) {
      const picked = sameChoice(f.choice, o.choice);
      const b = choices.createEl("button", { cls: `odd-conflict-choice${picked ? " is-picked" : ""}` });
      if (picked) setIcon(b.createSpan({ cls: "odd-conflict-choice-check" }), "check");
      b.createSpan({ cls: "odd-conflict-choice-label", text: o.label });
      b.createSpan({ cls: "odd-conflict-choice-hint", text: o.hint });
      b.disabled = busy;
      b.onclick = () => this.choose(f, picked ? null : o.choice);
    }

    if (byLine) this.renderLineByLineBar(el, f, busy);
  }

  /** Title, how it works, and the "Use this version" button for the editor below. */
  private renderLineByLineBar(el: HTMLElement, f: SessionFile, busy: boolean) {
    const who = theirsLabel(f);
    el.createDiv({ cls: "odd-conflict-section-title", text: "Or combine them line by line" });
    el.createDiv({
      cls: "odd-conflict-detail-explain",
      text:
        `Left: ${who} version. Right: the result, which starts as yours and already has every change ` +
        `that doesn't clash. Highlighted places clash: use the buttons there, or edit the right side ` +
        `freely. When it looks right, click Use this version.`
    });
    const bar = el.createDiv({ cls: "odd-conflict-use-bar" });
    const editor = this.slot?.path === f.path ? this.slot.editor : null;
    const picked = !!editor && f.choice?.pick === "custom" && f.choice.content === editor.content;
    const use = bar.createEl("button", {
      cls: `odd-conflict-use${picked ? " is-picked" : " mod-cta"}`,
      text: picked ? "Using this version" : "Use this version"
    });
    if (picked) setIcon(use.createSpan({ cls: "odd-conflict-choice-check" }), "check");
    use.disabled = busy || !editor;
    use.setAttr("aria-label", "Keep the result on the right for this file");
    use.onclick = () => {
      if (!editor) return;
      const problem = resultProblem(f.path, editor.content);
      if (problem) {
        new Notice(problem, 10_000);
        return;
      }
      this.cancelDraftTimer();
      this.choose(f, { pick: "custom", content: editor.content });
    };
    const versions = this.slot?.path === f.path ? this.slot.versions : null;
    if (versions) {
      bar.createSpan({
        cls: "odd-conflict-use-hint",
        text:
          versions.clashes === 1
            ? "1 place clashes."
            : versions.clashes > 1
              ? `${versions.clashes} places clash.`
              : "Nothing clashes line by line."
      });
    }
  }

  private choose(f: SessionFile, choice: Resolution | null) {
    // A pending edit first, so it can't undo the choice right after.
    this.flushDraft();
    this.plugin.session.choose(f.path, choice);
    // Move on to the next file still to choose.
    const next = this.plugin.session.files.find((x) => !x.choice);
    if (choice && next) this.selected = next.path;
    this.refresh();
  }

  // ---------------------------------------------------------------- line-by-line editor

  private ensureEditor(host: HTMLElement, f: SessionFile) {
    const key = editorKey(f);
    if (this.slot?.key === key) return;
    this.dropEditor();
    host.empty();
    const slot: EditorSlot = { key, path: f.path, editor: null, versions: null, loading: true, failed: false };
    this.slot = slot;
    const loading = host.createDiv({ cls: "odd-conflict-preview-note", text: "Loading both versions…" });
    let p = this.merged.get(key);
    if (!p) {
      p = this.plugin.textVersions(f).catch(() => null);
      this.merged.set(key, p);
    }
    void p.then((versions) => {
      if (this.slot !== slot) return; // another file was opened meanwhile
      slot.loading = false;
      loading.remove();
      const tooBig = versions && Math.max(versions.mine.length, versions.theirs.length) > LINE_BY_LINE_MAX_CHARS;
      if (!versions || tooBig) {
        slot.failed = true;
        this.refresh();
        this.renderPreview(host, f);
        return;
      }
      slot.versions = versions;
      const draft = this.plugin.session.file(f.path)?.draft;
      slot.editor = new TextMergeEditor(host.createDiv({ cls: "odd-conflict-merge" }), {
        versions,
        ...(draft !== undefined ? { start: draft } : {}),
        theirsLabel: theirsLabel(f),
        onChange: () => this.scheduleDraft()
      });
      // The buttons above need the editor.
      this.refresh();
    });
  }

  private slotFailed(f: SessionFile): boolean {
    return this.slot?.key === editorKey(f) && this.slot.failed;
  }

  private scheduleDraft() {
    this.cancelDraftTimer();
    this.draftTimer = window.setTimeout(() => {
      this.draftTimer = null;
      this.saveDraft();
    }, DRAFT_DELAY);
  }

  private cancelDraftTimer() {
    if (this.draftTimer !== null) window.clearTimeout(this.draftTimer);
    this.draftTimer = null;
  }

  /** Save a pending edit now (before switching file, finishing or closing). */
  private flushDraft() {
    if (this.draftTimer === null) return;
    this.cancelDraftTimer();
    this.saveDraft();
  }

  private saveDraft() {
    const slot = this.slot;
    if (!slot?.editor || !this.plugin.session.has(slot.path)) return;
    this.plugin.session.setDraft(slot.path, slot.editor.content);
  }

  private dropEditor() {
    this.flushDraft();
    this.slot?.editor?.destroy();
    this.slot = null;
  }

  // ---------------------------------------------------------------- simple preview

  /** Both versions side by side (text), or a short note (canvas, images, other files). */
  private renderPreview(el: HTMLElement, f: SessionFile) {
    const preview = el.createDiv({ cls: "odd-conflict-preview" });
    if (f.kind !== "text") {
      preview.createDiv({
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
      const col = preview.createDiv({ cls: "odd-conflict-preview-col" });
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

/** Text changed on both sides: the line-by-line view applies. */
function lineByLine(f: SessionFile): boolean {
  return f.kind === "text" && !!f.ours && !!f.theirs;
}

function editorKey(f: SessionFile): string {
  return [f.path, f.base ?? "", f.ours ?? "", f.theirs ?? ""].join("\0");
}

function sameChoice(a: Resolution | null, b: Resolution): boolean {
  return !!a && a.pick === b.pick;
}
