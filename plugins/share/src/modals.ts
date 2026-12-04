import { type Share, addPath, isHiddenPath, isoDay } from "@oddsidian/shared";
import {
  type App,
  type ButtonComponent,
  FuzzySuggestModal,
  Modal,
  Setting,
  type TAbstractFile,
  TFolder
} from "obsidian";

/** What the share dialog returns. */
export interface ShareDraft {
  name: string;
  paths: string[];
  /** Last day the link works (`YYYY-MM-DD`), or null for no end. */
  expires: string | null;
  /** Edit only: make a new link (the current one stops working). */
  newLink: boolean;
}

const DEFAULT_DAYS = 30;

function inDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return isoDay(d);
}

/**
 * The share dialog: create a share (`existing` null) or change one ("Settings" in the panel).
 * All text in Setting rows, like every Odd settings screen.
 */
class ShareModal extends Modal {
  private draft: ShareDraft;
  private temporary: boolean;
  private done = false;
  /** Share/Save, and the date row: kept to update them while typing without re-rendering. */
  private cta: ButtonComponent | null = null;
  private dateRow: Setting | null = null;

  constructor(
    app: App,
    private readonly existing: Share | null,
    initial: { name: string; paths: string[] },
    private readonly resolve: (d: ShareDraft | null) => void
  ) {
    super(app);
    this.draft = {
      name: existing?.name ?? initial.name,
      paths: existing ? [...existing.paths] : initial.paths.reduce<string[]>((acc, p) => addPath(acc, p), []),
      expires: existing?.expires ?? null,
      newLink: false
    };
    this.temporary = this.draft.expires !== null;
  }

  override onOpen() {
    this.setTitle(this.existing ? `Share settings: ${this.existing.name}` : "Share");
    this.modalEl.addClass("odd-share-modal");
    this.render();
  }

  private render() {
    const el = this.contentEl;
    el.empty();

    if (!this.existing) {
      new Setting(el).setDesc(
        "This makes a web page with what you pick below. It follows the vault: when changes are " +
          "synced, the page shows them. Anyone with the link can see it."
      );
    }

    new Setting(el)
      .setName("Page name")
      .setDesc("The title visitors see.")
      .addText((t) => {
        t.setValue(this.draft.name).onChange((v) => {
          this.draft.name = v;
          this.updateCta();
        });
        if (!this.existing) window.setTimeout(() => t.inputEl.select(), 0);
      });

    new Setting(el).setName("Content").setHeading();
    if (this.draft.paths.length === 0) {
      new Setting(el).setDesc("Nothing yet: add a note or a folder.");
    }
    for (const path of this.draft.paths) {
      const file = this.app.vault.getAbstractFileByPath(path);
      const row = new Setting(el)
        .setName(path)
        .setDesc(!file ? "Not in the vault any more" : file instanceof TFolder ? "Folder, with everything inside" : "")
        .addExtraButton((b) =>
          b
            .setIcon("x")
            .setTooltip("Remove from the share")
            .onClick(() => {
              this.draft.paths = this.draft.paths.filter((p) => p !== path);
              this.render();
            })
        );
      row.settingEl.addClass("odd-share-modal-item");
    }
    new Setting(el).addButton((b) =>
      b.setButtonText("Add a note or folder…").onClick(async () => {
        const picked = await pickPath(this.app, this.draft.paths);
        if (!picked) return;
        this.draft.paths = addPath(this.draft.paths, picked);
        this.render();
      })
    );

    new Setting(el).setName("Access").setHeading();
    new Setting(el)
      .setName("Who can see it")
      .addDropdown((d) => d.addOption("link", "Anyone with the link").setValue("link").setDisabled(true));

    new Setting(el)
      .setName("Temporary share")
      .setDesc("The link stops working after a date.")
      .addToggle((t) =>
        t.setValue(this.temporary).onChange((v) => {
          this.temporary = v;
          if (v && !this.draft.expires) this.draft.expires = inDays(DEFAULT_DAYS);
          this.render();
        })
      );
    this.dateRow = null;
    if (this.temporary) {
      this.dateRow = new Setting(el).setName("Link valid until").addText((t) => {
        t.inputEl.type = "date";
        t.inputEl.min = isoDay(new Date());
        t.setValue(this.draft.expires ?? "").onChange((v) => {
          this.draft.expires = v || null;
          this.updateCta();
        });
      });
    }

    if (this.existing) {
      const reset = new Setting(el)
        .setName("New link")
        .setDesc(
          this.draft.newLink
            ? "A new link will be made when you save. The current one will stop working."
            : "Makes a new link. The current one stops working: send the new one to whoever should still see it."
        )
        .addButton((b) => {
          b.setButtonText(this.draft.newLink ? "Keep the current link" : "Make a new link").onClick(() => {
            this.draft.newLink = !this.draft.newLink;
            this.render();
          });
          if (!this.draft.newLink) b.setWarning();
        });
      if (this.draft.newLink) reset.descEl.addClass("mod-warning");
    }

    new Setting(el)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
      .addButton((b) => {
        this.cta = b
          .setButtonText(this.existing ? "Save" : "Share")
          .setCta()
          .onClick(() => {
            if (!this.valid()) return;
            this.done = true;
            this.close();
          });
      });
    this.updateCta();
  }

  /** A name, some content, and for a temporary share a date from today on. */
  private valid(): boolean {
    return this.draft.name.trim() !== "" && this.draft.paths.length > 0 && this.dateOk();
  }

  private dateOk(): boolean {
    // ISO days compare as strings.
    return !this.temporary || (this.draft.expires !== null && this.draft.expires >= isoDay(new Date()));
  }

  private updateCta() {
    this.cta?.setDisabled(!this.valid());
    if (this.dateRow) {
      const ok = this.dateOk();
      this.dateRow.setDesc(ok ? "Including that day." : "Pick a date from today on.");
      this.dateRow.descEl.toggleClass("mod-warning", !ok);
    }
  }

  override onClose() {
    this.contentEl.empty();
    const expires = this.temporary ? this.draft.expires : null;
    this.resolve(this.done ? { ...this.draft, name: this.draft.name.trim(), expires } : null);
  }
}

/** Opens the share dialog; resolves with the choices, or null when cancelled. */
export function editShareDialog(
  app: App,
  existing: Share | null,
  initial: { name: string; paths: string[] } = { name: "", paths: [] }
): Promise<ShareDraft | null> {
  return new Promise((resolve) => new ShareModal(app, existing, initial, resolve).open());
}

class PathPicker extends FuzzySuggestModal<TAbstractFile> {
  private chosen: TAbstractFile | null = null;

  constructor(
    app: App,
    private readonly exclude: string[],
    private readonly done: (path: string | null) => void
  ) {
    super(app);
    this.setPlaceholder("Note, file or folder to add…");
  }

  getItems(): TAbstractFile[] {
    return this.app.vault
      .getAllLoadedFiles()
      .filter((f) => f.path !== "/" && !isHiddenPath(f.path) && !this.exclude.includes(f.path));
  }

  getItemText(f: TAbstractFile): string {
    return f instanceof TFolder ? `${f.path}/` : f.path;
  }

  onChooseItem(f: TAbstractFile) {
    this.chosen = f;
  }

  override onClose() {
    super.onClose();
    // onChooseItem runs after onClose: wait for it.
    window.setTimeout(() => this.done(this.chosen?.path ?? null), 0);
  }
}

function pickPath(app: App, exclude: string[]): Promise<string | null> {
  return new Promise((resolve) => new PathPicker(app, exclude, resolve).open());
}

export function confirmModal(app: App, title: string, body: string, cta: string): Promise<boolean> {
  return new Promise((resolve) => {
    const modal = new Modal(app);
    let ok = false;
    modal.setTitle(title);
    new Setting(modal.contentEl).setDesc(body);
    new Setting(modal.contentEl)
      .addButton((b) => b.setButtonText("Cancel").onClick(() => modal.close()))
      .addButton((b) =>
        b
          .setButtonText(cta)
          .setWarning()
          .onClick(() => {
            ok = true;
            modal.close();
          })
      );
    modal.onClose = () => resolve(ok);
    modal.open();
  });
}
