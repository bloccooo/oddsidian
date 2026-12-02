/**
 * A small solid cloud after the name of shared files and folders in the file explorer. One generated
 * <style> keyed on the explorer's `data-path` attributes (private DOM, like Odd Git Sync's
 * highlighting): survives re-renders, and if Obsidian renames the attribute the badge just
 * disappears. Uses the name's `::after` (git sync uses the row's, Odd Explorer the row's `::before`).
 */
export class ExplorerBadges {
  private readonly el: HTMLStyleElement;
  private last = "";

  constructor() {
    this.el = document.head.createEl("style", { attr: { id: "odd-share-explorer" } });
  }

  update(paths: Iterable<string>) {
    const selectors: string[] = [];
    for (const p of [...paths].sort()) {
      selectors.push(`.nav-file-title[data-path=${attr(p)}] .nav-file-title-content::after`);
      selectors.push(`.nav-folder-title[data-path=${attr(p)}] .nav-folder-title-content::after`);
    }
    const css = selectors.length ? `${selectors.join(",\n")} {\n${BADGE}\n}` : "";
    if (css === this.last) return;
    this.last = css;
    this.el.textContent = css;
  }

  destroy() {
    this.el.remove();
  }
}

function attr(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\a ")}"`;
}

// Lucide "cloud", filled.
const CLOUD =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="black" stroke="black" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg>'
  );

const BADGE = `  content: "";
  display: inline-block;
  width: 0.9em;
  height: 0.9em;
  margin-left: 0.4em;
  vertical-align: -0.1em;
  background-color: var(--interactive-accent);
  -webkit-mask: url("${CLOUD}") center / contain no-repeat;
  mask: url("${CLOUD}") center / contain no-repeat;`;
