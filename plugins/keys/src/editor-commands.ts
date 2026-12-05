// Editing commands Obsidian doesn't have, made from CodeMirror's own (the editor under notes and
// canvas cards). No keys of their own: the settings tab recommends them. Code files (Odd Files)
// already answer to the same keys.

import { copyLineDown, copyLineUp } from "@codemirror/commands";
import { selectNextOccurrence } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import type { Editor, Plugin } from "obsidian";
import { COPY_LINE_DOWN, COPY_LINE_UP, SELECT_NEXT_MATCH } from "./recommended";

type CmCommand = (view: EditorView) => boolean;

/** Obsidian's private CodeMirror view behind an editor. */
function cmOf(editor: Editor): EditorView | null {
  return (editor as unknown as { cm?: EditorView }).cm ?? null;
}

export function addEditorCommands(plugin: Plugin): void {
  const add = (id: string, name: string, run: CmCommand) =>
    plugin.addCommand({
      id,
      name,
      editorCheckCallback: (checking, editor) => {
        const cm = cmOf(editor);
        if (!cm) return false;
        if (!checking) run(cm);
        return true;
      }
    });
  add(SELECT_NEXT_MATCH, "Select the next match too (several cursors)", selectNextOccurrence);
  add(COPY_LINE_UP, "Copy line up", copyLineUp);
  add(COPY_LINE_DOWN, "Copy line down", copyLineDown);
}
