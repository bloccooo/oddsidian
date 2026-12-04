// The profile form, used by the setup window and the settings tab. All text sits in Setting rows.
import { renderAvatar } from "@oddsidian/shared/identity";
import { PERSON_COLORS, type Person, colorFor, initialOf } from "@oddsidian/shared";
import { Setting } from "obsidian";

export type Draft = Omit<Person, "id">;

/** A Setting name made of an avatar followed by the person's name. */
export function personName(p: { name: string; initial?: string; color: string }): DocumentFragment {
  const frag = document.createDocumentFragment();
  const wrap = frag.createSpan({ cls: "odd-identity-person" });
  renderAvatar(wrap, { name: p.name, initial: initialOf(p), color: p.color, person: null }, 22);
  wrap.createSpan({ text: p.name || "Your name" });
  return frag;
}

/**
 * Draws the editable fields of `draft` into `el` and calls `changed` after every edit
 * (the draft is updated in place).
 */
export function renderProfileForm(el: HTMLElement, draft: Draft, changed: () => void): void {
  const preview = new Setting(el).setDesc("This is how your teammates see you.");
  const refresh = () => preview.setName(personName(draft));
  refresh();

  let colorTouched = draft.color !== colorFor(draft.name);
  const update = () => {
    refresh();
    changed();
  };

  const nameDesc = "Shown on your comments and in the history of changes.";
  const nameRow = new Setting(el)
    .setName("Name")
    .setDesc(nameDesc)
    .addText((t) =>
      t
        .setPlaceholder("Alex")
        .setValue(draft.name)
        .onChange((v) => {
          draft.name = v.trim();
          // Without a name nothing is saved: say so instead of silently ignoring the edits.
          nameRow.setDesc(draft.name ? nameDesc : "A name is needed: nothing is saved without one.");
          nameRow.descEl.toggleClass("mod-warning", !draft.name);
          // Until a colour is picked, it follows the name (same name → same colour everywhere).
          if (!colorTouched) {
            draft.color = colorFor(draft.name);
            paintSwatches();
          }
          update();
        })
    );

  new Setting(el)
    .setName("Initial")
    .setDesc("One or two letters in your round badge. Leave empty to use the first letter of your name.")
    .addText((t) => {
      t.inputEl.maxLength = 2;
      t.inputEl.addClass("odd-identity-initial");
      t.setPlaceholder(initialOf({ name: draft.name }))
        .setValue(draft.initial)
        .onChange((v) => {
          draft.initial = v.trim();
          update();
        });
    });

  const colorRow = new Setting(el).setName("Colour").setDesc("Your badge colour.");
  const swatches = colorRow.controlEl.createDiv({ cls: "odd-identity-swatches" });
  const pick = (c: string) => {
    colorTouched = true;
    draft.color = c;
    paintSwatches();
    update();
  };
  const buttons = PERSON_COLORS.map((c) => {
    const b = swatches.createEl("button", { cls: "odd-identity-swatch", attr: { "aria-label": c } });
    b.style.background = c;
    b.onclick = (e) => {
      e.preventDefault();
      pick(c);
    };
    return { c, b };
  });
  function paintSwatches() {
    for (const { c, b } of buttons) b.toggleClass("is-active", c === draft.color);
  }
  paintSwatches();

  new Setting(el)
    .setName("Email")
    .setDesc("Saved with your changes in the history (git). Visible to the team.")
    .addText((t) => {
      t.inputEl.type = "email";
      t.setPlaceholder("alex@example.com")
        .setValue(draft.email)
        .onChange((v) => {
          draft.email = v.trim();
          update();
        });
    });

  new Setting(el)
    .setName("GitHub account")
    .setDesc("Your account name on GitHub or the team's Git server, without the @. Optional.")
    .addText((t) =>
      t
        .setPlaceholder("alex")
        .setValue(draft.github)
        .onChange((v) => {
          draft.github = v.trim().replace(/^@/, "");
          update();
        })
    );
}
