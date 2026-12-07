// Saving a picture next to the note (the vault's attachment folder) and putting it in the note.
import { announceFilesAdded } from "@oddsidian/shared/obsidian";
import { type App, MarkdownView, Notice, type TFile } from "obsidian";
import { appendBlock, blockInsert } from "./text";

/** The note to put the picture in, remembered before our window opens. */
export interface Target {
  view: MarkdownView;
  file: TFile;
}

export function currentTarget(app: App): Target | null {
  const view = app.workspace.getActiveViewOfType(MarkdownView);
  return view?.file ? { view, file: view.file } : null;
}

export async function insertPicture(app: App, target: Target, name: string, data: string | ArrayBuffer) {
  const { view, file } = target;
  const path = await app.fileManager.getAvailablePathForAttachment(name, file.path);
  const picture =
    typeof data === "string" ? await app.vault.create(path, data) : await app.vault.createBinary(path, data);
  const link = app.fileManager.generateMarkdownLink(picture, file.path);
  const embed = link.startsWith("!") ? link : `!${link}`;

  if (view.file === file && view.getMode() === "source") {
    const { editor } = view;
    const cursor = editor.getCursor();
    const text = blockInsert(editor.getLine(cursor.line), cursor.ch, embed);
    editor.replaceSelection(text);
    editor.focus();
  } else {
    await app.vault.process(file, (note) => appendBlock(note, embed));
    new Notice(`Added at the end of ${file.basename}.`);
  }
  // Other Odd plugins hear about new files (Odd Images leaves small WebP and SVG as they are).
  announceFilesAdded(app, [picture.path]);
}
