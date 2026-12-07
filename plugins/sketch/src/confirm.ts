// "Are you sure?" before throwing work away.
import { type App, Modal, Setting } from "obsidian";

export function confirmDiscard(app: App, title: string, text: string, keep: string): Promise<boolean> {
  return new Promise((resolve) => {
    let discard = false;
    const modal = new (class extends Modal {
      override onOpen() {
        this.titleEl.setText(title);
        this.contentEl.createEl("p", { text });
        new Setting(this.contentEl)
          .addButton((b) => b.setButtonText(keep).onClick(() => this.close()))
          .addButton((b) =>
            b
              .setButtonText("Discard")
              .setWarning()
              .onClick(() => {
                discard = true;
                this.close();
              })
          );
      }
      override onClose() {
        resolve(discard);
      }
    })(app);
    modal.open();
  });
}
