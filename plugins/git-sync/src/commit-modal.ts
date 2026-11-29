import { type App, Modal } from "obsidian";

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
export function confirmModal(app: App, title: string, body: string, cta: string): Promise<boolean> {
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
        buttons.createEl("button", { text: "Cancel" }).onclick = () => this.close();
      }
      override onClose() {
        this.contentEl.empty();
        resolve(confirmed);
      }
    })(app);
    modal.open();
  });
}
