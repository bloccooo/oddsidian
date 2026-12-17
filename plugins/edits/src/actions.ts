// Running edits on an Obsidian editor, and the things they need to ask for (a file, a folder).
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { pluginMethod } from "@oddsidian/shared/obsidian";
import { openEmojiPanel } from "./emoji";
import { type App, type Editor, FuzzySuggestModal, Notice, TFile, TFolder } from "obsidian";
import type { BlockItem } from "./blocks";
import { convertBlock } from "./convert";
import { addFootnote, insertBlock, type TextEdit } from "./format";

/** Applies a TextEdit as one undo step and sets the selection it asks for. */
export function applyEdit(editor: Editor, edit: TextEdit) {
  if (edit.changes.length > 0) {
    editor.transaction({
      changes: edit.changes.map((c) => ({
        from: editor.offsetToPos(c.from),
        to: editor.offsetToPos(c.to),
        text: c.insert
      }))
    });
  }
  editor.setSelection(editor.offsetToPos(edit.selFrom), editor.offsetToPos(edit.selTo));
  editor.focus();
}

/** Runs `fn` on the whole note text and the current selection. */
export function runEdit(editor: Editor, fn: (doc: string, from: number, to: number) => TextEdit) {
  const a = editor.posToOffset(editor.getCursor("from"));
  const b = editor.posToOffset(editor.getCursor("to"));
  applyEdit(editor, fn(editor.getValue(), a, b));
}

/** Is the position inside code (inline or block) or math? Uses the editor's CodeMirror view (private, guarded). */
export function inCode(editor: Editor, offset: number): boolean {
  const cm = (editor as unknown as { cm?: EditorView }).cm;
  if (!cm) return false;
  try {
    const node = syntaxTree(cm.state).resolveInner(offset, -1);
    return /code|math/i.test(node.name);
  } catch {
    return false;
  }
}

/** A link to `file` from the note at `sourcePath`, following the vault's link settings. */
export function linkTo(app: App, file: TFile, sourcePath: string, alias?: string): string {
  return app.fileManager.generateMarkdownLink(file, sourcePath, undefined, alias);
}

export class FilePickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly files: TFile[],
    placeholder: string,
    private readonly onPick: (file: TFile) => void
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }
  getItems() {
    return this.files;
  }
  getItemText(file: TFile) {
    return file.extension === "md" ? file.path.slice(0, -3) : file.path;
  }
  onChooseItem(file: TFile) {
    this.onPick(file);
  }
}

export class FolderPickerModal extends FuzzySuggestModal<TFolder> {
  constructor(
    app: App,
    private readonly folders: TFolder[],
    placeholder: string,
    private readonly onPick: (folder: TFolder) => void
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }
  getItems() {
    return this.folders;
  }
  getItemText(folder: TFolder) {
    return folder.path;
  }
  onChooseItem(folder: TFolder) {
    this.onPick(folder);
  }
}

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp"]);

/** Folders with pictures directly inside, most pictures first. */
function imageFolders(app: App): TFolder[] {
  const counts = new Map<TFolder, number>();
  for (const f of app.vault.getFiles()) {
    if (IMAGE_EXT.has(f.extension.toLowerCase()) && f.parent) counts.set(f.parent, (counts.get(f.parent) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].path.localeCompare(b[0].path)).map(([f]) => f);
}

/** Runs a / menu block at `at` (an offset in the note). */
export function runBlock(app: App, editor: Editor, sourcePath: string, item: BlockItem, at: number) {
  const doc = editor.getValue();
  const a = item.action;
  switch (a.type) {
    case "convert":
      return applyEdit(editor, convertBlock(doc, at, at, a.to));
    case "block":
      return applyEdit(editor, insertBlock(doc, at, a.text, a.cursor));
    case "footnote":
      return applyEdit(editor, addFootnote(doc, at));
    case "link":
      return pickAndLink(app, editor, sourcePath, at, at);
    case "figma":
      return insertFigma(app, editor, sourcePath, at);
    case "gallery":
      return insertGallery(app, editor, at);
    case "image":
      return insertImage(app, editor, sourcePath, at);
    case "emoji":
      return openEmojiPanel(editor);
    case "plugin":
      return pluginMethod<() => void>(app, a.method)?.();
  }
}

/** Asks for a file and links it at [from, to]; selected text becomes the link's text. */
export function pickAndLink(app: App, editor: Editor, sourcePath: string, from: number, to: number) {
  const files = app.vault.getFiles().filter((f) => !f.path.startsWith("."));
  new FilePickerModal(app, files, "Link to which file?", (file) => {
    const doc = editor.getValue();
    const alias = doc.slice(from, to).trim() || undefined;
    const link = linkTo(app, file, sourcePath, alias);
    applyEdit(editor, {
      changes: [{ from, to, insert: link }],
      selFrom: from + link.length,
      selTo: from + link.length
    });
  }).open();
}

export function insertFigma(app: App, editor: Editor, sourcePath: string, at: number) {
  const files = app.vault.getFiles().filter((f) => f.extension === "figma");
  if (files.length === 0) {
    new Notice("No Figma links in the vault yet. Make one first: New… at the top of the file list → Figma link.");
    return;
  }
  new FilePickerModal(app, files, "Which Figma link?", (file) => {
    const embed = "!" + linkTo(app, file, sourcePath);
    applyEdit(editor, insertBlock(editor.getValue(), at, embed + "\n"));
  }).open();
}

export function insertImage(app: App, editor: Editor, sourcePath: string, at: number) {
  const files = app.vault.getFiles().filter((f) => IMAGE_EXT.has(f.extension.toLowerCase()) && !f.path.startsWith("."));
  if (files.length === 0) {
    new Notice("No pictures in the vault yet. Paste or drop one into the note instead.");
    return;
  }
  new FilePickerModal(app, files, "Which picture?", (file) => {
    const embed = "!" + linkTo(app, file, sourcePath);
    applyEdit(editor, insertBlock(editor.getValue(), at, embed + "\n"));
  }).open();
}

export function insertGallery(app: App, editor: Editor, at: number) {
  const folders = imageFolders(app);
  if (folders.length === 0) {
    new Notice("No folders with pictures in the vault yet.");
    return;
  }
  new FolderPickerModal(app, folders, "Show which folder as a gallery?", (folder) => {
    applyEdit(editor, insertBlock(editor.getValue(), at, "```gallery\n" + folder.path + "\n```\n"));
  }).open();
}
