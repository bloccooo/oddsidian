// The "/" block menu and the "@" file picker: popups while typing (Obsidian's EditorSuggest).
import { pluginMethod } from "@oddsidian/shared/obsidian";
import {
  type Editor,
  type EditorPosition,
  EditorSuggest,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  type TFile,
  prepareFuzzySearch,
  setIcon
} from "obsidian";
import { inCode, linkTo, runBlock } from "./actions";
import { type BlockItem, searchBlocks } from "./blocks";
import { emojiPanelAvailable } from "./emoji";
import type EditsPlugin from "./main";
import { mentionTrigger, slashTrigger } from "./triggers";

export class SlashSuggest extends EditorSuggest<BlockItem> {
  constructor(private readonly plugin: EditsPlugin) {
    super(plugin.app);
    this.limit = 50;
  }

  onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.slashMenu) return null;
    const t = slashTrigger(editor.getLine(cursor.line).slice(0, cursor.ch));
    if (!t || inCode(editor, editor.posToOffset(cursor))) return null;
    return { start: { line: cursor.line, ch: t.start }, end: cursor, query: t.query };
  }

  getSuggestions(ctx: EditorSuggestContext): BlockItem[] {
    return searchBlocks(ctx.query).filter(({ action }) =>
      action.type === "plugin"
        ? pluginMethod(this.app, action.method) !== null
        : action.type !== "emoji" || emojiPanelAvailable()
    );
  }

  renderSuggestion(item: BlockItem, el: HTMLElement) {
    el.addClass("odd-edits-suggestion");
    setIcon(el.createSpan({ cls: "odd-edits-suggestion-icon" }), item.icon);
    el.createSpan({ text: item.title });
  }

  selectSuggestion(item: BlockItem) {
    const ctx = this.context;
    if (!ctx) return;
    const { editor, start, end, file } = ctx;
    editor.replaceRange("", start, end);
    runBlock(this.app, editor, file?.path ?? "", item, editor.posToOffset(start));
  }
}

interface FileMatch {
  file: TFile;
  score: number;
}

export class MentionSuggest extends EditorSuggest<FileMatch> {
  constructor(private readonly plugin: EditsPlugin) {
    super(plugin.app);
    this.limit = 30;
  }

  onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.mentionPicker) return null;
    const t = mentionTrigger(editor.getLine(cursor.line).slice(0, cursor.ch));
    if (!t || inCode(editor, editor.posToOffset(cursor))) return null;
    return { start: { line: cursor.line, ch: t.start }, end: cursor, query: t.query };
  }

  getSuggestions(ctx: EditorSuggestContext): FileMatch[] {
    const files = this.app.vault.getFiles().filter((f) => !f.path.startsWith(".") && f !== ctx.file);
    const query = ctx.query.trim();
    if (!query) {
      // Nothing typed yet: recently opened files first.
      const recent = this.app.workspace.getLastOpenFiles();
      const byPath = new Map(files.map((f) => [f.path, f]));
      const out = recent.map((p) => byPath.get(p)).filter((f): f is TFile => !!f);
      return out.map((file, i) => ({ file, score: -i }));
    }
    const match = prepareFuzzySearch(query);
    const out: FileMatch[] = [];
    for (const file of files) {
      const name = match(file.extension === "md" ? file.basename : file.name);
      const path = name ? null : match(file.path);
      const r = name ?? path;
      // Name matches beat path-only matches; notes beat other files slightly.
      if (r) out.push({ file, score: r.score + (name ? 0 : -5) + (file.extension === "md" ? 0.5 : 0) });
    }
    return out.sort((a, b) => b.score - a.score);
  }

  renderSuggestion({ file }: FileMatch, el: HTMLElement) {
    el.addClass("odd-edits-suggestion", "mod-complex");
    const content = el.createDiv({ cls: "suggestion-content" });
    content.createDiv({ cls: "suggestion-title", text: file.extension === "md" ? file.basename : file.name });
    const folder = file.parent && !file.parent.isRoot() ? file.parent.path : "";
    if (folder) content.createDiv({ cls: "suggestion-note", text: folder });
  }

  selectSuggestion({ file }: FileMatch) {
    const ctx = this.context;
    if (!ctx) return;
    const link = linkTo(this.app, file, ctx.file?.path ?? "");
    ctx.editor.replaceRange(link, ctx.start, ctx.end);
    ctx.editor.setCursor({ line: ctx.start.line, ch: ctx.start.ch + link.length });
  }
}
