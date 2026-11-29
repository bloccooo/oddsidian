// Typing "[[" in a text cell suggests vault files, like in a note. Uses Obsidian's own
// suggestion classes so it looks the same as the editor's link suggestions.
import { type App, type TFile, prepareFuzzySearch } from "obsidian";

type Field = HTMLInputElement | HTMLTextAreaElement;

const MAX = 12;

export class LinkSuggest {
  private box: HTMLElement | null = null;
  private files: TFile[] = [];
  private selected = 0;
  private start = -1;

  constructor(
    private app: App,
    private field: Field,
    private sourcePath: () => string
  ) {
    // Registered before the cell's own key handler, so arrows/Enter/Escape go here first while open.
    (field as HTMLElement).addEventListener("keydown", this.onKey);
    field.addEventListener("input", this.update);
    field.addEventListener("blur", () => this.close());
  }

  get isOpen() {
    return this.box !== null;
  }

  close() {
    this.box?.remove();
    this.box = null;
  }

  private update = () => {
    const caret = this.field.selectionStart ?? 0;
    const before = this.field.value.slice(0, caret);
    const open = before.lastIndexOf("[[");
    const query = open >= 0 ? before.slice(open + 2) : "";
    if (open < 0 || /[\]|\n]/.test(query)) return this.close();
    this.start = open;

    const all = this.app.vault.getFiles();
    if (!query.trim()) {
      this.files = [...all].sort((a, b) => b.stat.mtime - a.stat.mtime).slice(0, MAX);
    } else {
      const match = prepareFuzzySearch(query.trim());
      this.files = all
        .flatMap((f) => {
          const m = match(f.extension === "md" ? f.path.slice(0, -3) : f.path);
          return m ? [{ f, score: m.score }] : [];
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX)
        .map((x) => x.f);
    }
    this.selected = 0;
    this.draw();
  };

  private draw() {
    if (!this.files.length) return this.close();
    const doc = this.field.ownerDocument;
    if (!this.box) {
      this.box = doc.body.createDiv({ cls: "suggestion-container odd-table-suggest" });
      this.box.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the cell
    }
    const list = this.box;
    list.empty();
    const inner = list.createDiv({ cls: "suggestion" });
    this.files.forEach((f, i) => {
      const item = inner.createDiv({ cls: "suggestion-item mod-complex" });
      if (i === this.selected) item.addClass("is-selected");
      const content = item.createDiv({ cls: "suggestion-content" });
      content.createDiv({ cls: "suggestion-title", text: f.extension === "md" ? f.basename : f.name });
      const folder = f.parent && !f.parent.isRoot() ? f.parent.path : "";
      if (folder) content.createDiv({ cls: "suggestion-note", text: folder });
      item.addEventListener("mousemove", () => {
        if (this.selected !== i) {
          this.selected = i;
          this.highlight();
        }
      });
      item.addEventListener("click", () => this.choose(f));
    });
    const r = this.field.getBoundingClientRect();
    const win = doc.defaultView ?? window;
    list.style.left = `${Math.round(r.left)}px`;
    list.style.top = `${Math.round(r.bottom + 4)}px`;
    const box = list.getBoundingClientRect();
    if (box.bottom > win.innerHeight - 8) list.style.top = `${Math.max(8, r.top - 4 - box.height)}px`;
  }

  private highlight() {
    this.box
      ?.querySelectorAll(".suggestion-item")
      .forEach((el, i) => el.toggleClass("is-selected", i === this.selected));
    this.box?.querySelector(".is-selected")?.scrollIntoView({ block: "nearest" });
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.isOpen) return;
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      stop();
      const n = this.files.length;
      this.selected = (this.selected + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
      this.highlight();
    } else if (e.key === "Enter" || e.key === "Tab") {
      stop();
      const f = this.files[this.selected];
      if (f) this.choose(f);
    } else if (e.key === "Escape") {
      stop();
      this.close();
    }
  };

  private choose(file: TFile) {
    const value = this.field.value;
    const caret = this.field.selectionStart ?? value.length;
    let after = value.slice(caret);
    if (after.startsWith("]]")) after = after.slice(2);
    const link = `[[${this.app.metadataCache.fileToLinktext(file, this.sourcePath(), true)}]]`;
    this.field.value = value.slice(0, this.start) + link + after;
    const pos = this.start + link.length;
    this.field.setSelectionRange(pos, pos);
    this.close();
    this.field.dispatchEvent(new Event("input"));
  }
}
