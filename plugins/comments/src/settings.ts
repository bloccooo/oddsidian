import { type App, type Plugin, PluginSettingTab, Setting } from "obsidian";
import { identityApi } from "@oddsidian/shared/identity";
import { settingsHowItWorks, settingsIntro, settingsSection } from "@oddsidian/shared/obsidian";
import type { Authors } from "./author";

export class CommentsSettingTab extends PluginSettingTab {
  override icon = "message-square";

  constructor(
    app: App,
    plugin: Plugin,
    private readonly authors: Authors
  ) {
    super(app, plugin);
  }

  override display() {
    const { containerEl: el } = this;
    el.empty();
    settingsIntro(
      el,
      "Odd Comments",
      "Lets you add comments and annotations to notes, files, canvases and more, and talk them through with teammates."
    );

    settingsSection(el, "mine");
    const identity = identityApi(this.app);
    if (identity) {
      const me = identity.me();
      new Setting(el)
        .setName("Your profile")
        .setDesc(
          me
            ? `Your comments are signed ${me.name}, from your Odd Identity profile.`
            : "Set up your Odd Identity profile so teammates see who wrote each comment."
        )
        .addButton((b) =>
          b.setButtonText(me ? "Edit profile" : "Set up").onClick(() => {
            if (me) identity.openSettings();
            else void identity.setUp().then(() => this.display());
          })
        );
    } else {
      new Setting(el)
        .setName("Your name")
        .setDesc("Shown on your comments.")
        .addText((t) =>
          t
            .setPlaceholder("Alex")
            .setValue(this.authors.localName)
            .onChange((v) => {
              this.authors.localName = v;
            })
        );
    }

    settingsHowItWorks(el, [
      [
        "Add a comment",
        "Right-click text or a canvas → Add comment, or the comment button at the top right. Comments can go on text in a " +
          "note, on a whole file, on a spot or card of a canvas, or on a cell of a table."
      ],
      ["Mentions", "Type @ in a comment to mention a teammate."],
      ["Draw on pictures", "When you comment on a picture, you can draw your notes right on top of it."],
      ["Comments overview", "The Comments panel (💬 in the left bar) lists every open comment, to explore and reply."]
    ]);
  }
}
