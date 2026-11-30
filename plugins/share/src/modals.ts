import type { Share } from "@oddsidian/shared";
import { type App, Modal, Setting, SuggestModal } from "obsidian";

const NEW = "new" as const;
type Choice = Share | typeof NEW;

/** "Share…": pick an existing share to add the items to, or make a new one. */
class PickShareModal extends SuggestModal<Choice> {
  private chosen: Choice | null = null;

  constructor(
    app: App,
    private readonly shares: Share[],
    what: string,
    private readonly done: (c: Choice | null) => void
  ) {
    super(app);
    this.setPlaceholder(`Share ${what} in…`);
    this.setInstructions([
      { command: "↵", purpose: "choose" },
      { command: "esc", purpose: "cancel" }
    ]);
  }

  getSuggestions(query: string): Choice[] {
    const q = query.trim().toLowerCase();
    return [NEW, ...this.shares.filter((s) => !q || s.name.toLowerCase().includes(q))];
  }

  renderSuggestion(c: Choice, el: HTMLElement) {
    if (c === NEW) {
      el.createDiv({ text: "New share…" });
      el.createEl("small", { text: "A new link for these items only", cls: "odd-share-muted" });
      return;
    }
    el.createDiv({ text: c.name });
    const n = c.paths.length;
    el.createEl("small", { text: `${n} item${n === 1 ? "" : "s"}`, cls: "odd-share-muted" });
  }

  onChooseSuggestion(c: Choice) {
    this.chosen = c;
  }

  override onClose() {
    super.onClose();
    // onChooseSuggestion runs before onClose; defer so the choice is in.
    window.setTimeout(() => this.done(this.chosen), 0);
  }
}

export function pickShare(app: App, shares: Share[], what: string): Promise<Choice | null> {
  return new Promise((resolve) => new PickShareModal(app, shares, what, resolve).open());
}

export { NEW as NEW_SHARE };

/** A one-line text prompt; Enter confirms. Resolves null when cancelled. */
export function askText(app: App, title: string, label: string, initial: string, cta: string): Promise<string | null> {
  return new Promise((resolve) => {
    const modal = new Modal(app);
    let value = initial;
    let ok = false;
    modal.setTitle(title);
    new Setting(modal.contentEl).setName(label).addText((t) => {
      t.setValue(initial).onChange((v) => (value = v));
      t.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && value.trim()) {
          e.preventDefault();
          ok = true;
          modal.close();
        }
      });
      window.setTimeout(() => {
        t.inputEl.focus();
        t.inputEl.select();
      }, 0);
    });
    new Setting(modal.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => modal.close()))
      .addButton((b) =>
        b
          .setButtonText(cta)
          .setCta()
          .onClick(() => {
            if (!value.trim()) return;
            ok = true;
            modal.close();
          })
      );
    modal.onClose = () => resolve(ok ? value.trim() : null);
    modal.open();
  });
}

export function confirmModal(app: App, title: string, body: string, cta: string, warning = true): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = new Modal(app);
    let ok = false;
    modal.setTitle(title);
    new Setting(modal.contentEl).setDesc(body);
    new Setting(modal.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => modal.close()))
      .addButton((b) => {
        b.setButtonText(cta).onClick(() => {
          ok = true;
          modal.close();
        });
        if (warning) b.setWarning();
        else b.setCta();
      });
    modal.onClose = () => resolve(ok);
    modal.open();
  });
}
