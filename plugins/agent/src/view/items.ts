// One chat item → DOM. Answers are rendered as Obsidian markdown (wikilinks work).
import { type App, Component, MarkdownRenderer, setIcon } from "obsidian";
import type { Item } from "../chat/transcript";

const STATUS_ICON = { running: "loader", done: "check", failed: "x", refused: "ban" } as const;

export interface ItemContext {
  app: App;
  /** Tool rows the user opened. */
  expanded: Set<string>;
  openFile: (vaultPath: string, newTab: boolean) => void;
  rerender: (id: string) => void;
}

/** Fills `el` for `item`. Returns a component to unload before the next render (markdown). */
export function renderItem(el: HTMLElement, item: Item, ctx: ItemContext): Component | null {
  el.empty();
  el.className = `odd-agent-item odd-agent-${item.kind}`;
  switch (item.kind) {
    case "user":
      el.createDiv({ cls: "odd-agent-bubble", text: item.text });
      return null;

    case "notice":
      el.toggleClass("is-error", item.tone === "error");
      el.setText(item.text);
      return null;

    case "text": {
      const component = new Component();
      component.load();
      el.toggleClass("is-streaming", item.streaming);
      void MarkdownRenderer.render(ctx.app, item.text, el.createDiv({ cls: "markdown-rendered" }), "", component);
      return component;
    }

    case "tool": {
      el.addClass(`is-${item.status}`);
      const open = ctx.expanded.has(item.id);
      const line = el.createDiv({ cls: "odd-agent-tool-line" });
      setIcon(line.createSpan({ cls: "odd-agent-tool-icon" }), STATUS_ICON[item.status]);
      line.createSpan({ cls: "odd-agent-tool-verb", text: item.line.verb });
      const file = item.line.file;
      if (file?.label) {
        if (file.vaultPath) {
          const vaultPath = file.vaultPath;
          const a = line.createEl("a", { cls: "odd-agent-tool-file", text: file.label, attr: { href: "#" } });
          a.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            ctx.openFile(vaultPath, e.metaKey || e.ctrlKey);
          };
        } else line.createSpan({ cls: "odd-agent-tool-file", text: file.label });
      }
      if (item.line.detail) line.createSpan({ cls: "odd-agent-tool-detail", text: item.line.detail });
      setIcon(line.createSpan({ cls: "odd-agent-tool-chevron" }), open ? "chevron-down" : "chevron-right");
      line.onclick = () => {
        if (open) ctx.expanded.delete(item.id);
        else ctx.expanded.add(item.id);
        ctx.rerender(item.id);
      };
      if (open) {
        const details = el.createDiv({ cls: "odd-agent-tool-details" });
        const input = typeof item.input.command === "string" ? item.input.command : JSON.stringify(item.input, null, 2);
        details.createEl("pre", { text: input });
        if (item.result) details.createEl("pre", { cls: "odd-agent-tool-result", text: item.result });
      }
      return null;
    }
  }
}
