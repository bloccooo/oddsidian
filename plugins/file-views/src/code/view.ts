import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting
} from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection
} from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { TextFileView, type TFile, type WorkspaceLeaf } from "obsidian";
import { openWithDefaultApp } from "@oddsidian/shared/obsidian";
import type FileViewsPlugin from "../main";
import { HTML_VIEW_TYPE } from "../html/view";
import { detectIndent } from "./indent";
import { languageForExtension } from "./languages";
import { streamLanguage } from "./modes";

export const CODE_VIEW_TYPE = "odd-code";

/** Marks changes we make ourselves (loading the file), so they don't trigger a save. */
const fromDisk = Annotation.define<boolean>();

// Colours come from Obsidian's own code-block variables, so every theme just works.
const obsidianHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.controlKeyword, t.operatorKeyword], color: "var(--code-keyword)" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "var(--code-string)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--code-comment)", fontStyle: "italic" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "var(--code-function)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.literal], color: "var(--code-value)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--code-property)" },
  { tag: [t.tagName, t.typeName, t.className, t.namespace], color: "var(--code-tag)" },
  { tag: [t.operator, t.derefOperator], color: "var(--code-operator)" },
  { tag: [t.punctuation, t.bracket, t.separator], color: "var(--code-punctuation)" },
  { tag: [t.heading, t.strong], fontWeight: "bold", color: "var(--code-important)" },
  { tag: [t.meta, t.processingInstruction, t.annotation], color: "var(--code-important)" },
  { tag: t.inserted, color: "var(--color-green)" },
  { tag: t.deleted, color: "var(--color-red)" },
  { tag: t.invalid, color: "var(--text-error)" }
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "var(--code-size, var(--font-text-size))" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-monospace)", lineHeight: "1.5" },
  ".cm-gutters": {
    backgroundColor: "var(--background-primary)",
    color: "var(--text-faint)",
    borderRight: "1px solid var(--background-modifier-border)"
  },
  ".cm-activeLineGutter": { backgroundColor: "var(--background-modifier-hover)", color: "var(--text-muted)" },
  ".cm-activeLine": { backgroundColor: "var(--background-modifier-hover)" },
  ".cm-content": { caretColor: "var(--caret-color, var(--text-normal))" },
  ".cm-selectionMatch": { backgroundColor: "var(--text-highlight-bg)" }
});

/** Read/write view for code and text files: highlighting, line numbers, multi-cursor. */
export class CodeView extends TextFileView {
  private editor: EditorView | null = null;
  private readonly language = new Compartment();
  private readonly wrapping = new Compartment();

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: FileViewsPlugin
  ) {
    super(leaf);
  }

  override getViewType() {
    return CODE_VIEW_TYPE;
  }

  override getIcon() {
    return "file-code";
  }

  override getDisplayText() {
    return this.file?.name ?? "Code";
  }

  override async onOpen() {
    this.contentEl.addClass("odd-code-view");
    this.addAction("wrap-text", "Wrap long lines", () => {
      this.plugin.settings.wrapLines = !this.plugin.settings.wrapLines;
      void this.plugin.persistSettings();
      this.plugin.refreshCodeViews();
    });
    this.addAction("external-link", "Open in default app", () => {
      if (this.file) openWithDefaultApp(this.app, this.file.path);
    });
    this.editor = new EditorView({ parent: this.contentEl, state: this.makeState("") });
  }

  override async onClose() {
    this.editor?.destroy();
    this.editor = null;
  }

  override async onLoadFile(file: TFile) {
    if (["html", "htm"].includes(file.extension)) {
      this.addPreviewAction();
    }
    await super.onLoadFile(file);
  }

  override async onUnloadFile(file: TFile) {
    this.previewAction?.remove();
    this.previewAction = null;
    await super.onUnloadFile(file);
  }

  private previewAction: HTMLElement | null = null;
  private addPreviewAction() {
    if (this.previewAction) return;
    this.previewAction = this.addAction("play", "Show the page", () => {
      if (this.file) void this.leaf.setViewState({ type: HTML_VIEW_TYPE, state: { file: this.file.path } });
    });
  }

  override getViewData(): string {
    return this.editor?.state.doc.toString() ?? this.data;
  }

  override setViewData(data: string, clear: boolean): void {
    if (!this.editor) return;
    if (clear) {
      this.editor.setState(this.makeState(data));
      return;
    }
    const current = this.editor.state.doc.toString();
    if (current === data) return;
    // The file changed on disk (e.g. after a sync): replace the text, keep the cursor if possible.
    const head = Math.min(this.editor.state.selection.main.head, data.length);
    this.editor.dispatch({
      changes: { from: 0, to: current.length, insert: data },
      selection: { anchor: head },
      annotations: fromDisk.of(true)
    });
  }

  override clear(): void {
    this.editor?.setState(this.makeState(""));
  }

  /** Re-applies settings (line wrapping) without reloading the file. */
  refreshSettings() {
    this.editor?.dispatch({ effects: this.wrapping.reconfigure(this.wrapExtension()) });
  }

  private wrapExtension(): Extension {
    return this.plugin.settings.wrapLines ? EditorView.lineWrapping : [];
  }

  private makeState(doc: string): EditorState {
    const lang = this.file ? languageForExtension(this.file.extension) : null;
    return EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        foldGutter(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        indentUnit.of(detectIndent(doc)),
        syntaxHighlighting(obsidianHighlight, { fallback: true }),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ activateOnTyping: false }),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab
        ]),
        theme,
        this.language.of(lang ? streamLanguage(lang) : []),
        this.wrapping.of(this.wrapExtension()),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          if (update.transactions.some((tr) => tr.annotation(fromDisk))) return;
          this.requestSave();
        })
      ]
    });
  }
}
