import {
  type Editor,
  type EditorPosition,
  MarkdownView,
  type MarkdownFileInfo,
  Notice,
  TFile,
  TFolder,
  type TAbstractFile
} from "obsidian";
import type ImagesPlugin from "../main";
import { encodeWebp, type EncodeResult } from "./encode";
import { type ByHandCount, byHandSummary, extensionOf, isCandidate, pastedName, webpPath } from "./rules";

/**
 * A file we expect to appear because this person just added it (drop, paste, Odd Explorer's
 * paste). Only those get converted: files arriving from a git pull never match.
 */
interface Expected {
  /** Exact vault path, or folder prefix ending in "/" (everything inside counts). */
  path?: string;
  /** Byte size of a dropped/pasted file (its vault path isn't known yet). */
  size?: number;
  /** Dropped on a canvas or into a note: wait until the new link is saved before renaming. */
  linked: boolean;
  until: number;
}

const EXPECT_MS = 15_000;
const LINK_WAIT_MS = 8_000;
/** Pasting/dropping into a note: show "Adding pictures…" if it takes longer than this. */
const SLOW_ADD_MS = 400;

/** What happened to one file: encoded or skipped, failed (error shown), or gone (deleted meanwhile). */
type Outcome = EncodeResult | { kind: "failed" } | null;

/**
 * Turns pictures this person adds into WebP (smaller, same look, transparency kept).
 *
 * - Paste / drop pictures into a note: converted *before* saving, so the note links straight
 *   to the .webp file.
 * - Anything else (drop on the file list or a canvas, Odd Explorer's paste, a mix of pictures
 *   and other files): the file is saved as is, then converted and renamed to .webp; Obsidian
 *   updates every link to it.
 * - Right-click a picture or folder → "Make pictures smaller" does it by hand.
 */
export class AutoConvert {
  private expected: Expected[] = [];
  /** Paths we wrote ourselves (already converted): ignore their create event. */
  private ownWrites = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  /** "Make pictures smaller" is running: a second request is refused instead of queuing it all again. */
  private byHandBusy = false;

  constructor(private readonly plugin: ImagesPlugin) {}

  private get app() {
    return this.plugin.app;
  }

  load() {
    const { app, plugin } = this;
    plugin.registerEvent(
      app.workspace.on("editor-paste", (evt, editor, info) =>
        this.onEditorTransfer(evt, evt.clipboardData, editor, info, null)
      )
    );
    plugin.registerEvent(
      app.workspace.on("editor-drop", (evt, editor, info) =>
        this.onEditorTransfer(evt, evt.dataTransfer, editor, info, evt)
      )
    );
    // Drops / pastes outside a note's editor (file list, canvas…). Capture phase: we only take
    // notes here, Obsidian does the actual saving.
    plugin.registerDomEvent(document, "drop", (e) => this.onOtherTransfer(e.dataTransfer, e.target), true);
    plugin.registerDomEvent(document, "paste", (e) => this.onOtherTransfer(e.clipboardData, e.target), true);
    app.workspace.onLayoutReady(() => plugin.registerEvent(app.vault.on("create", (f) => this.onCreate(f))));

    plugin.registerEvent(
      app.workspace.on("file-menu", (menu, file) => {
        // Folders: from the gallery's ⋯ menu instead (Odd Gallery calls makePicturesSmaller).
        if (!(file instanceof TFile && isCandidate(file.path))) return;
        menu.addItem((item) =>
          item
            .setTitle("Make picture smaller")
            .setIcon("image-down")
            .setSection("action")
            .onClick(() => void this.convertByHand([file]))
        );
      })
    );
    plugin.registerEvent(
      app.workspace.on("files-menu", (menu, files) => {
        if (!files.some((f) => f instanceof TFolder || (f instanceof TFile && isCandidate(f.path)))) return;
        menu.addItem((item) =>
          item
            .setTitle("Make pictures smaller")
            .setIcon("image-down")
            .setSection("action")
            .onClick(() => void this.convertByHand(files))
        );
      })
    );
  }

  private get enabled() {
    return this.plugin.settings.autoConvert;
  }

  // ---- Paste / drop into a note ---------------------------------------------------------

  private onEditorTransfer(
    evt: ClipboardEvent | DragEvent,
    data: DataTransfer | null,
    editor: Editor,
    info: MarkdownView | MarkdownFileInfo,
    drop: DragEvent | null
  ) {
    if (!this.enabled || evt.defaultPrevented || !data || data.files.length === 0) return;
    const files = Array.from(data.files);
    const pictures = files.filter((f) => isCandidate(f.name || "image.png"));
    if (pictures.length === 0) return;
    if (pictures.length < files.length) {
      // Mixed with other files: let Obsidian save everything, convert the pictures afterwards.
      this.expectSizes(pictures, true);
      return;
    }
    evt.preventDefault();
    const at = drop ? (this.dropPosition(editor, drop) ?? editor.getCursor()) : null;
    const from = at ?? editor.getCursor("from");
    const to = at ?? editor.getCursor("to");
    void this.insertPictures(pictures, editor, info.file?.path ?? "", from, to, !drop);
  }

  /** Where in the text the pictures were dropped (CodeMirror behind the editor; guarded). */
  private dropPosition(editor: Editor, evt: DragEvent): EditorPosition | null {
    const cm = (editor as unknown as { cm?: { posAtCoords(c: { x: number; y: number }): number | null } }).cm;
    try {
      const offset = cm?.posAtCoords({ x: evt.clientX, y: evt.clientY });
      return typeof offset === "number" ? editor.offsetToPos(offset) : null;
    } catch {
      return null;
    }
  }

  private async insertPictures(
    pictures: File[],
    editor: Editor,
    sourcePath: string,
    from: EditorPosition,
    to: EditorPosition,
    pasted: boolean
  ) {
    const { app } = this;
    const links: string[] = [];
    // Big photos take a moment each: say so, or people paste again and get duplicates.
    let notice: Notice | undefined;
    const slow = window.setTimeout(() => {
      notice = new Notice(pictures.length === 1 ? "Adding the picture…" : `Adding ${pictures.length} pictures…`, 0);
    }, SLOW_ADD_MS);
    for (const picture of pictures) {
      try {
        const original = await picture.arrayBuffer();
        const name = picture.name || "image.png";
        const ext = extensionOf(name) || "png";
        // Clipboard pictures (screenshots) are all called "image.png".
        const base = pasted && /^image\.\w+$/i.test(name) ? pastedName(new Date()) : name.slice(0, -(ext.length + 1));
        const result = await encodeWebp(original, name, this.plugin.settings);
        const bytes = result.kind === "converted" ? result.bytes : original;
        const path = await app.fileManager.getAvailablePathForAttachment(
          `${base}.${result.kind === "converted" ? "webp" : ext}`,
          sourcePath
        );
        this.ownWrites.add(path);
        const file = await app.vault.createBinary(path, bytes);
        links.push(`!${app.fileManager.generateMarkdownLink(file, sourcePath)}`);
      } catch (e) {
        console.error("[odd-images] couldn't add a picture", e);
        new Notice(`Couldn't add “${picture.name}”. Try again; if it keeps failing, the picture may be damaged.`);
      }
    }
    window.clearTimeout(slow);
    notice?.hide();
    if (links.length === 0) return;
    const text = links.join("\n");
    editor.replaceRange(text, from, to);
    editor.setCursor(editor.offsetToPos(editor.posToOffset(from) + text.length));
  }

  // ---- Everything else: convert after Obsidian saved the file ---------------------------

  private onOtherTransfer(data: DataTransfer | null, target: EventTarget | null) {
    if (!this.enabled || !data || data.files.length === 0) return;
    const el = target instanceof HTMLElement ? target : null;
    // Notes are handled by the editor-paste / editor-drop events above.
    if (el?.closest(".markdown-source-view")) return;
    const pictures = Array.from(data.files).filter((f) => isCandidate(f.name || "image.png"));
    this.expectSizes(pictures, !!el?.closest(".canvas-wrapper, .workspace-leaf-content[data-type='canvas']"));
  }

  private expectSizes(files: File[], linked: boolean) {
    const until = Date.now() + EXPECT_MS;
    for (const f of files) this.expected.push({ size: f.size, linked, until });
  }

  /**
   * Called by other Odd plugins (Odd Explorer's paste) with the vault paths of files or
   * folders they just added for this person.
   */
  filesAdded(paths: string[]) {
    if (!this.enabled) return;
    const until = Date.now() + EXPECT_MS;
    for (const p of paths) {
      const existing = this.app.vault.getAbstractFileByPath(p);
      if (existing instanceof TFile) {
        if (isCandidate(existing.path)) this.enqueue(existing, false);
      } else {
        // A folder (maybe not indexed yet), or a file the vault hasn't noticed yet.
        if (existing instanceof TFolder) for (const f of picturesIn([existing])) this.enqueue(f, false);
        this.expected.push({
          path: existing instanceof TFolder || !extensionOf(p) ? `${p}/` : p,
          linked: false,
          until
        });
      }
    }
  }

  private onCreate(file: TAbstractFile) {
    if (!(file instanceof TFile) || !isCandidate(file.path)) return;
    if (this.ownWrites.delete(file.path)) return;
    const now = Date.now();
    this.expected = this.expected.filter((e) => e.until > now);
    const i = this.expected.findIndex(
      (e) =>
        (e.path !== undefined && (e.path === file.path || (e.path.endsWith("/") && file.path.startsWith(e.path)))) ||
        (e.size !== undefined && e.size === file.stat.size)
    );
    if (i === -1) return;
    const match = this.expected[i]!;
    if (!match.path?.endsWith("/")) this.expected.splice(i, 1);
    this.enqueue(file, match.linked);
  }

  private enqueue(file: TFile, linked: boolean): Promise<Outcome> {
    const job = this.queue.then(() => this.convertFile(file, linked));
    this.queue = job.catch(() => undefined);
    return job;
  }

  /** Converts one vault file in place and renames it to .webp (links follow). */
  private async convertFile(file: TFile, linked: boolean): Promise<Outcome> {
    const { app } = this;
    if (!app.vault.getAbstractFileByPath(file.path)) return null; // deleted meanwhile
    try {
      const original = await app.vault.readBinary(file);
      const result = await encodeWebp(original, file.path, this.plugin.settings);
      if (result.kind !== "converted") return result;
      if (linked) await this.waitUntilLinked(file);
      await app.vault.modifyBinary(file, result.bytes);
      if (file.extension !== "webp") {
        const next = webpPath(file.path, (p) => !!app.vault.getAbstractFileByPath(p));
        await app.fileManager.renameFile(file, next);
      }
      return result;
    } catch (e) {
      console.error("[odd-images] couldn't convert", file.path, e);
      new Notice(`Couldn't make “${file.name}” smaller. Try again; if it keeps failing, the picture may be damaged.`);
      return { kind: "failed" };
    }
  }

  /**
   * Renaming updates links only in saved notes/canvases. Right after a drop the note or canvas
   * linking to the new file may not be saved yet, so wait (a little) until some file links to it.
   */
  private async waitUntilLinked(file: TFile) {
    const { app } = this;
    const linked = () => Object.values(app.metadataCache.resolvedLinks).some((links) => file.path in links);
    const view = app.workspace.getActiveViewOfType(MarkdownView);
    if (view) await view.save().catch(() => undefined);
    const end = Date.now() + LINK_WAIT_MS;
    while (!linked() && Date.now() < end) await sleep(300);
    await sleep(300); // let the canvas / editor finish its own save
  }

  // ---- By hand ---------------------------------------------------------------------------

  async convertByHand(items: TAbstractFile[]) {
    if (this.byHandBusy) {
      new Notice("Already making pictures smaller: wait until it's done.");
      return;
    }
    const files = picturesIn(items);
    if (files.length === 0) {
      new Notice("No pictures to make smaller here.");
      return;
    }
    this.byHandBusy = true;
    const label = files.length === 1 ? "1 picture" : `${files.length} pictures`;
    const notice = new Notice(`Making ${label} smaller…`, 0);
    const count: ByHandCount = { converted: 0, saved: 0, animated: 0, unreadable: 0, noEncoder: 0, failed: 0 };
    try {
      for (const [i, f] of files.entries()) {
        if (files.length > 1) notice.setMessage(`Making pictures smaller… ${i + 1} / ${files.length}`);
        const before = f.stat.size;
        const result = await this.enqueue(f, false);
        if (result?.kind === "converted") {
          count.converted++;
          count.saved += before - result.bytes.byteLength;
        } else if (result?.kind === "failed") count.failed++;
        else if (result?.kind === "skipped" && result.reason === "animated") count.animated++;
        else if (result?.kind === "skipped" && result.reason === "unreadable") count.unreadable++;
        else if (result?.kind === "skipped" && result.reason === "no-webp-encoder") count.noEncoder++;
      }
    } finally {
      this.byHandBusy = false;
      notice.hide();
    }
    new Notice(byHandSummary(count));
  }
}

/** Convertible pictures in these files/folders (folders: everything inside, subfolders too). */
function picturesIn(items: TAbstractFile[]): TFile[] {
  const out: TFile[] = [];
  const walk = (f: TAbstractFile) => {
    if (f instanceof TFile) {
      if (isCandidate(f.path)) out.push(f);
    } else if (f instanceof TFolder) f.children.forEach(walk);
  };
  items.forEach(walk);
  return out;
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
