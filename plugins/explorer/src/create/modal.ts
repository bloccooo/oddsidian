import { type App, Modal, Notice, Setting } from "obsidian";
import { normalizeExtension, safeBaseName } from "./names";

/** Asks for a name and an extension ("py", "json", "txt"…). */
export class TextFileModal extends Modal {
  constructor(
    app: App,
    private readonly onDone: (name: string, extension: string) => void
  ) {
    super(app);
  }

  override onOpen() {
    this.setTitle("New text or code file");
    let name = "Untitled";
    let extension = "";
    new Setting(this.contentEl).setName("Name").addText((t) => {
      t.setValue(name).onChange((v) => (name = v));
    });
    new Setting(this.contentEl)
      .setName("Extension")
      .setDesc("The part after the dot: txt, py, json, gd…")
      .addText((t) => {
        t.setPlaceholder("txt").onChange((v) => (extension = v));
        window.setTimeout(() => t.inputEl.focus(), 0);
      });
    const submit = () => {
      const ext = normalizeExtension(extension || "txt");
      if (!ext) {
        new Notice("The extension can only have letters, numbers, - and _ (for example: py).");
        return;
      }
      this.close();
      this.onDone(safeBaseName(name), ext);
    };
    this.scope.register([], "Enter", (e) => {
      e.preventDefault();
      submit();
    });
    new Setting(this.contentEl).addButton((b) => b.setButtonText("Create").setCta().onClick(submit));
  }

  override onClose() {
    this.contentEl.empty();
  }
}
