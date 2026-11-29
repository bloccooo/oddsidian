import type { RepoState } from "./git/repo";
import { type FileSyncState, localUnsynced } from "./file-state";

/**
 * Highlights unsynced files (and the folders containing them) in the file explorer.
 * Uses one generated <style> element keyed on the explorer's `data-path` attributes
 * instead of touching Obsidian's DOM, so it survives the explorer re-rendering.
 * (`data-path` isn't public API; if Obsidian renames it, highlighting silently stops.)
 */
export class ExplorerHighlighter {
  private readonly el: HTMLStyleElement;
  private last = "";

  constructor() {
    this.el = document.head.createEl("style", { attr: { id: "odd-git-sync-explorer" } });
  }

  update(state: RepoState | null) {
    const css = state ? buildCss(state) : "";
    if (css === this.last) return;
    this.last = css;
    this.el.textContent = css;
  }

  destroy() {
    this.el.remove();
  }
}

const MARK: Partial<Record<FileSyncState, string>> = {
  new: "A",
  changed: "M",
  unpushed: "↑",
  conflicted: "!"
};

function attr(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ")}"`;
}

function buildCss(state: RepoState): string {
  const rules: string[] = [];
  const folders = new Set<string>();
  const local = localUnsynced(state);
  for (const [path, s] of local) {
    const sel = `.nav-file-title[data-path=${attr(path)}]`;
    rules.push(`${sel} { --odd-git-color: var(--odd-git-${s}); }`);
    rules.push(`${sel} .nav-file-title-content { color: var(--odd-git-color); }`);
    rules.push(`${sel}::after { content: "${MARK[s] ?? "●"}"; }`);
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  for (const p of state.incoming) {
    if (local.has(p)) continue;
    rules.push(`.nav-file-title[data-path=${attr(p)}] { --odd-git-color: var(--odd-git-incoming); }`);
    rules.push(`.nav-file-title[data-path=${attr(p)}]::after { content: "↓"; }`);
  }
  for (const f of folders) rules.push(`.nav-folder-title[data-path=${attr(f)}]::after { content: "●"; }`);
  return rules.join("\n");
}
