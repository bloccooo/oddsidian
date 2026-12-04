import { loadLocal } from "@oddsidian/shared/obsidian";
import { type App, Modal } from "obsidian";
import groups from "unicode-emoji-json/data-by-group.json";
import { matchesQuery, pushRecent } from "./value";

interface EmojiEntry {
  emoji: string;
  name: string;
}
interface EmojiGroup {
  name: string;
  emojis: EmojiEntry[];
}

const GROUPS = (groups as unknown as EmojiGroup[]).filter((g) => g.name !== "Component");
const RECENT_KEY = "odd-explorer:recentEmoji";

/** Emoji grid with search and "recently used". Resolves with the emoji, "" to remove, or null if cancelled. */
export function pickEmoji(app: App, current: string | null): Promise<string | null> {
  return new Promise((resolve) => new EmojiModal(app, current, resolve).open());
}

class EmojiModal extends Modal {
  private result: string | null = null;
  private grid!: HTMLElement;

  constructor(
    app: App,
    private readonly current: string | null,
    private readonly done: (v: string | null) => void
  ) {
    super(app);
  }

  private recent(): string[] {
    return loadLocal<unknown[]>(this.app, RECENT_KEY, []).filter((e): e is string => typeof e === "string");
  }

  override onOpen() {
    this.modalEl.addClass("odd-emoji-modal");
    this.setTitle("Note icon");
    const top = this.contentEl.createDiv({ cls: "odd-emoji-top" });
    const search = top.createEl("input", {
      cls: "odd-emoji-search",
      attr: { type: "search", placeholder: "Search emoji (e.g. fire, map, sword)…" }
    });
    if (this.current) {
      const remove = top.createEl("button", { text: "Remove icon" });
      remove.onclick = () => this.finish("");
    }
    this.grid = this.contentEl.createDiv({ cls: "odd-emoji-scroll" });
    search.oninput = () => this.render(search.value);
    search.onkeydown = (e) => {
      if (e.key === "Enter") {
        const first = this.grid.querySelector<HTMLElement>(".odd-emoji");
        if (first?.textContent) this.finish(first.textContent);
      }
    };
    this.render("");
    window.setTimeout(() => search.focus(), 0);
  }

  private render(query: string) {
    this.grid.empty();
    const q = query.trim();
    const section = (title: string, list: EmojiEntry[]) => {
      if (!list.length) return;
      this.grid.createDiv({ cls: "odd-emoji-group", text: title });
      const row = this.grid.createDiv({ cls: "odd-emoji-grid" });
      for (const e of list) {
        const b = row.createEl("button", { cls: "odd-emoji", text: e.emoji, attr: { "aria-label": e.name } });
        if (e.emoji === this.current) b.addClass("is-current");
        b.onclick = () => this.finish(e.emoji);
      }
    };
    if (!q) {
      section(
        "Recently used",
        this.recent().map((emoji) => ({ emoji, name: emoji }))
      );
      for (const g of GROUPS) section(g.name, g.emojis);
      return;
    }
    const hits = GROUPS.flatMap((g) => g.emojis.filter((e) => matchesQuery(e.name, q)));
    if (hits.length) section(`${hits.length} found`, hits.slice(0, 400));
    else this.grid.createDiv({ cls: "odd-emoji-none", text: "No emoji found." });
  }

  private finish(value: string) {
    if (value) this.app.saveLocalStorage(RECENT_KEY, pushRecent(this.recent(), value));
    this.result = value;
    this.close();
  }

  override onClose() {
    this.contentEl.empty();
    this.done(this.result);
  }
}
