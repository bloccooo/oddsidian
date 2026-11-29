// "Who are you?": pick your existing team profile (second computer) or create one.
import type { Person } from "@oddsidian/shared";
import { type App, Modal, Setting } from "obsidian";
import { type Draft, personName, renderProfileForm } from "./form";

export interface SetupChoice {
  /** An existing profile picked with "This is me". */
  existing?: Person;
  /** A new profile to create. */
  draft?: Draft;
}

export class SetupModal extends Modal {
  private choice: SetupChoice | null = null;

  constructor(
    app: App,
    private readonly people: Person[],
    private readonly prefill: Draft,
    private readonly done: (c: SetupChoice | null) => void
  ) {
    super(app);
  }

  override onOpen() {
    const { contentEl } = this;
    contentEl.addClass("odd-identity-setup");
    this.setTitle("Who are you?");
    new Setting(contentEl).setDesc(
      "Your teammates see your name and colour on comments, on changes and on the pages you have open. " +
        "This takes a minute, once."
    );

    if (this.people.length) {
      new Setting(contentEl).setName("Already have a profile?").setHeading();
      new Setting(contentEl).setDesc("If you set it up on another computer, pick it:");
      for (const p of this.people) {
        new Setting(contentEl)
          .setName(personName(p))
          .setDesc([p.email, p.github && `@${p.github}`].filter(Boolean).join(" · "))
          .addButton((b) =>
            b.setButtonText("This is me").onClick(() => {
              this.choice = { existing: p };
              this.close();
            })
          );
      }
      new Setting(contentEl).setName("New here? Create your profile").setHeading();
    }

    const draft: Draft = { ...this.prefill };
    let save: { setDisabled(d: boolean): unknown } | null = null;
    renderProfileForm(contentEl, draft, () => save?.setDisabled(!draft.name));
    new Setting(contentEl)
      .setDesc("You can change all of this later in Settings → Odd Identity.")
      .addButton((b) => b.setButtonText("Later").onClick(() => this.close()))
      .addButton((b) => {
        save = b;
        b.setButtonText("Save profile")
          .setCta()
          .setDisabled(!draft.name)
          .onClick(() => {
            if (!draft.name) return;
            this.choice = { draft };
            this.close();
          });
      });
  }

  override onClose() {
    this.contentEl.empty();
    this.done(this.choice);
  }
}

export function askSetup(app: App, people: Person[], prefill: Draft): Promise<SetupChoice | null> {
  return new Promise((resolve) => new SetupModal(app, people, prefill, resolve).open());
}
