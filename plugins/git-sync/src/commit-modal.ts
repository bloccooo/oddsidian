import { type App, Modal } from "obsidian";
import { type LargeFile, formatSize, lfsPatternFor } from "./large-files";

/** Small modal with a prefilled message. Enter sends, Escape cancels. */
export function askCommitMessage(app: App, title: string, initial = "edits"): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    const modal = new (class extends Modal {
      override onOpen() {
        this.titleEl.setText(title);
        this.contentEl.addClass("odd-git-sync-commit");
        const input = this.contentEl.createEl("input", { type: "text", value: initial });
        input.addClass("odd-git-sync-commit-input");
        const hint = this.contentEl.createDiv({ cls: "odd-git-sync-hint" });
        hint.setText("Enter to send · Esc to cancel");
        const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
        const send = buttons.createEl("button", { text: "Send", cls: "mod-cta" });
        const submit = () => {
          done = true;
          resolve(input.value.trim() || initial);
          this.close();
        };
        send.onclick = submit;
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            submit();
          }
        });
        window.setTimeout(() => input.select(), 0);
      }
      override onClose() {
        this.contentEl.empty();
        if (!done) resolve(null);
      }
    })(app);
    modal.open();
  });
}

/** Yes/no confirmation. Resolves true only when the (warning-styled) button is clicked. */
export function confirmModal(
  app: App,
  title: string,
  body: string,
  cta: string,
  cancelLabel = "Cancel"
): Promise<boolean> {
  return new Promise((resolve) => {
    let confirmed = false;
    const modal = new (class extends Modal {
      override onOpen() {
        this.titleEl.setText(title);
        this.contentEl.createEl("p", { text: body });
        const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
        const ok = buttons.createEl("button", { text: cta, cls: "mod-warning" });
        ok.onclick = () => {
          confirmed = true;
          this.close();
        };
        const cancel = buttons.createEl("button", { text: cancelLabel, cls: "mod-cta" });
        cancel.onclick = () => this.close();
        window.setTimeout(() => cancel.focus(), 0);
      }
      override onClose() {
        this.contentEl.empty();
        resolve(confirmed);
      }
    })(app);
    modal.open();
  });
}

/**
 * Warns about big files before they're pushed. Resolves true only when "… anyway" is clicked.
 * Over 50 MB without LFS: should be stored with LFS. Over 500 MB: probably not for the vault.
 */
export function confirmLargeFiles(app: App, files: LargeFile[], cta: string): Promise<boolean> {
  return new Promise((resolve) => {
    let confirmed = false;
    const modal = new (class extends Modal {
      override onOpen() {
        this.titleEl.setText(
          files.length === 1 ? "A very big file is about to be shared" : "Very big files are about to be shared"
        );
        this.contentEl.addClass("odd-git-sync-large");
        const list = this.contentEl.createEl("ul");
        for (const f of files) {
          const li = list.createEl("li");
          li.createEl("strong", { text: f.path.split("/").pop() ?? f.path });
          li.appendText(` · ${formatSize(f.size)}`);
          li.createDiv({ cls: "odd-git-sync-hint", text: f.path });
          li.createDiv({ text: problemText(f) });
        }
        this.contentEl.createEl("p", {
          cls: "odd-git-sync-hint",
          text: "Once pushed, a file stays in the vault's history for good, even if you delete it later."
        });
        const buttons = this.contentEl.createDiv({ cls: "modal-button-container" });
        const ok = buttons.createEl("button", { text: cta, cls: "mod-warning" });
        ok.onclick = () => {
          confirmed = true;
          this.close();
        };
        const cancel = buttons.createEl("button", { text: "Cancel", cls: "mod-cta" });
        cancel.onclick = () => this.close();
        window.setTimeout(() => cancel.focus(), 0);
      }
      override onClose() {
        this.contentEl.empty();
        resolve(confirmed);
      }
    })(app);
    modal.open();
  });
}

function problemText(f: LargeFile): string {
  if (f.problem === "too-big") {
    return (
      "Over 500 MB: this probably doesn't belong in the vault. Every teammate would download it. " +
      "Consider a shared drive, and put a link to it in a page instead."
    );
  }
  const pattern = lfsPatternFor(f.path);
  return (
    "Over 50 MB and not stored as a big file (Git LFS): every version of it is copied into " +
    "everyone's vault forever, and the server may refuse it. Ask whoever looks after the vault to add " +
    (pattern ? `“${pattern}” to the LFS list in .gitattributes.` : "it to the LFS list in .gitattributes.")
  );
}
