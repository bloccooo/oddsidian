import { CODE_VIEW_TYPE } from "@oddsidian/shared";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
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
import { TextFileView, type TFile, type WorkspaceLeaf } from "obsidian";
import type OddFilesPlugin from "../main";
import { HTML_VIEW_TYPE } from "../html/view";
import { SHEET_VIEW_TYPE } from "../sheet/view";
import { SVG_VIEW_TYPE } from "../svg/view";
import { streamHighlighter } from "./highlighter";
import { detectIndent } from "./indent";
import { languageForFile } from "./languages";
import { parserFor } from "./modes";

export { CODE_VIEW_TYPE };

/** Marks changes we make ourselves (loading the file), so they don't trigger a save. */
const fromDisk = Annotation.define<boolean>();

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

/** Read/write view for code and text files: colours, line numbers, multi-cursor. */
export class CodeView extends TextFileView {
  private editor: EditorView | null = null;
  private readonly language = new Compartment();
  private readonly wrapping = new Compartment();
  private fileActions: HTMLElement[] = [];

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: OddFilesPlugin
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
    this.editor = new EditorView({ parent: this.contentEl, state: this.makeState("") });
  }

  override async onClose() {
    this.editor?.destroy();
    this.editor = null;
  }

  override async onLoadFile(file: TFile) {
    const ext = file.extension.toLowerCase();
    if (ext === "html" || ext === "htm") this.addSwitch("play", "Show the page", HTML_VIEW_TYPE);
    if (ext === "csv" || ext === "tsv") this.addSwitch("table", "Show as table", SHEET_VIEW_TYPE);
    if (ext === "svg") this.addSwitch("image", "Show the picture", SVG_VIEW_TYPE);
    await super.onLoadFile(file);
  }

  override async onUnloadFile(file: TFile) {
    for (const el of this.fileActions) el.remove();
    this.fileActions = [];
    await super.onUnloadFile(file);
  }

  private addSwitch(icon: string, title: string, type: string) {
    this.fileActions.push(
      this.addAction(icon, title, () => {
        if (this.file) void this.leaf.setViewState({ type, state: { file: this.file.path } });
      })
    );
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
    // Whatever path Obsidian took to get here, make sure the colours match the file.
    const effects = this.language.reconfigure(this.languageExtension());
    if (current === data) {
      this.editor.dispatch({ effects });
      return;
    }
    // The file changed on disk (e.g. after a sync): replace the text, keep the cursor if possible.
    const head = Math.min(this.editor.state.selection.main.head, data.length);
    this.editor.dispatch({
      changes: { from: 0, to: current.length, insert: data },
      selection: { anchor: head },
      effects,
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

  private languageExtension(): Extension {
    const lang = this.file ? languageForFile(this.file.name, this.file.extension) : null;
    return lang ? streamHighlighter(parserFor(lang)) : [];
  }

  private makeState(doc: string): EditorState {
    return EditorState.create({
      doc,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentUnit.of(detectIndent(doc)),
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
          ...completionKeymap,
          indentWithTab
        ]),
        theme,
        EditorView.contentAttributes.of({ class: "odd-code-content" }),
        this.language.of(this.languageExtension()),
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
