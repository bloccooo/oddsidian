import { type Person, PEOPLE_DIR, colorFor } from "@oddsidian/shared";
import { RIBBON_CHANGED, RIBBON_HOST_METHOD, type RibbonItem } from "@oddsidian/shared/ribbon";
import { IDENTITY_CHANGED, type IdentityApi } from "@oddsidian/shared/identity";
import { callPlugins, loadLocal, pluginMethod, settingsIntro, settingsSection } from "@oddsidian/shared/obsidian";
import { type App, type EventRef, Notice, Plugin, PluginSettingTab, Setting, debounce } from "obsidian";
import { type Draft, personName, renderProfileForm } from "./form";
import { PeopleButton } from "./people-button";
import { askSetup } from "./setup-modal";
import { type Adapter, PeopleStore } from "./store";

/** Which profile is "me": per device, never in the vault. */
const ME_KEY = "odd-identity:me";
const RESCAN_MS = 30_000;

export default class IdentityPlugin extends Plugin {
  store!: PeopleStore;
  private ribbon!: HTMLElement;
  private button!: PeopleButton;
  private ready = false;
  private settingTab!: IdentitySettingTab;
  private setupOpen: Promise<Person | null> | null = null;

  override async onload() {
    this.store = new PeopleStore(this.app.vault.adapter as unknown as Adapter);
    this.settingTab = new IdentitySettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.ribbon = this.addRibbonIcon(
      "user-x",
      "Set up your profile: your teammates don't know who you are yet",
      () => void this.setUp()
    );
    this.ribbon.addClass("odd-identity-missing");
    this.ribbon.hide();
    // The real button is drawn by Odd Explorer at the bottom of the left bar (oddRibbonItems);
    // the icon above is the fallback without it, for setup only.
    this.button = new PeopleButton({
      app: this.app,
      me: () => this.me(),
      people: () => this.store.all(),
      setUp: () => void this.setUp(),
      openSettings: () => (this.me() ? this.openSettings() : void this.setUp())
    });
    this.registerEvent(this.app.workspace.on("layout-change", () => this.updateRibbon()));

    this.addCommand({
      id: "profile",
      name: "Edit my profile",
      callback: () => (this.me() ? this.openSettings() : void this.setUp())
    });

    this.register(
      this.store.onChange(() => {
        this.updateRibbon();
        this.settingTab.redraw();
        callPlugins(this.app, IDENTITY_CHANGED);
      })
    );

    // Teammates' profiles arrive with a git pull, outside Obsidian's index (dot-folder).
    // "raw" is a private vault event fired for every file change, dot-folders included.
    const vaultEvents = this.app.vault as unknown as { on(name: string, cb: (p: unknown) => void): EventRef };
    this.registerEvent(
      vaultEvents.on("raw", (path) => {
        if (typeof path === "string" && path.startsWith(`${PEOPLE_DIR}/`)) void this.store.scan();
      })
    );
    this.registerDomEvent(window, "focus", () => void this.store.scan());
    this.registerInterval(window.setInterval(() => void this.store.scan(), RESCAN_MS));

    this.app.workspace.onLayoutReady(() => {
      // Even if the folder can't be read, show the people button (it then offers setup).
      void this.store
        .scan()
        .catch((e: unknown) => console.error("[odd-identity] reading team profiles failed", e))
        .finally(() => {
          this.ready = true;
          this.updateRibbon();
          this.settingTab.redraw();
          callPlugins(this.app, IDENTITY_CHANGED);
        });
    });
  }

  override onunload() {
    // Odd Explorer asks again: this plugin is gone from the list by then.
    window.setTimeout(() => callPlugins(this.app, RIBBON_CHANGED), 0);
  }

  // ------------------------------------------------------------ public API (see shared/identity)

  /** Odd Presence has news: redraw the people button. */
  oddPresenceChanged() {
    this.updateRibbon();
  }

  /** The people button, drawn by Odd Explorer (see shared/ribbon). Hidden until the first scan. */
  oddRibbonItems(): RibbonItem[] {
    return this.ready ? [this.button.item()] : [];
  }

  oddIdentity(): IdentityApi {
    return {
      me: () => this.me(),
      people: () => this.store.all(),
      setUp: () => this.setUp(),
      openSettings: () => this.openSettings()
    };
  }

  me(): Person | null {
    const id = loadLocal<string>(this.app, ME_KEY, "");
    return id ? this.store.get(id) : null;
  }

  private setMe(id: string | null) {
    this.app.saveLocalStorage(ME_KEY, id);
    this.updateRibbon();
    callPlugins(this.app, IDENTITY_CHANGED);
  }

  /** Forget which profile is mine on this device (the profile file stays). */
  forgetMe() {
    this.setMe(null);
  }

  async saveMe(p: Person) {
    await this.store.save(p);
  }

  /** The "who are you?" window. One at a time, even if several plugins ask at once. */
  setUp(): Promise<Person | null> {
    const current = this.me();
    if (current) return Promise.resolve(current);
    this.setupOpen ??= (async () => {
      try {
        await this.store.scan();
        const choice = await askSetup(this.app, this.store.all(), this.prefill());
        if (!choice) return null;
        if (choice.existing) {
          this.setMe(choice.existing.id);
          new Notice(`Welcome back, ${choice.existing.name}.`);
          return choice.existing;
        }
        if (!choice.draft) return null;
        const person: Person = { id: this.store.newId(choice.draft.name), ...choice.draft };
        await this.store.save(person);
        this.setMe(person.id);
        new Notice("Profile saved. Sync to share it with your team.");
        return person;
      } catch (e) {
        console.error("[odd-identity] couldn't save the profile", e);
        new Notice("Couldn't save your profile. Try again; if it keeps failing, restart Obsidian.");
        return null;
      } finally {
        this.setupOpen = null;
        this.settingTab.redraw();
      }
    })();
    return this.setupOpen;
  }

  openSettings() {
    const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (!setting) return;
    setting.open();
    setting.openTabById(this.manifest.id);
  }

  /** What the other Odd plugins already know about this person (names typed before profiles existed). */
  private prefill(): Draft {
    const str = (key: string) => loadLocal(this.app, key, "").trim();
    const name = str("odd-comments:author") || str("odd-git-sync:authorName");
    return { name, initial: "", color: colorFor(name), email: str("odd-git-sync:authorEmail"), github: "" };
  }

  private updateRibbon() {
    callPlugins(this.app, RIBBON_CHANGED);
    // Hidden until the first scan, so it doesn't flash on startup.
    const hosted = pluginMethod<() => boolean>(this.app, RIBBON_HOST_METHOD)?.() ?? false;
    const show = !hosted && this.ready && !this.me();
    this.ribbon.toggle(show);
    // Without Odd Explorer: still first in the left bar, so it's not missed.
    if (show && this.ribbon.parentElement?.firstElementChild !== this.ribbon)
      this.ribbon.parentElement?.prepend(this.ribbon);
  }
}

class IdentitySettingTab extends PluginSettingTab {
  override icon = "user";

  constructor(
    app: App,
    private readonly plugin: IdentityPlugin
  ) {
    super(app, plugin);
  }

  /**
   * Redraw only if the tab is showing, and not while typing in it (edits save without a redraw;
   * saving one's own profile also lands here through the store's change event).
   */
  redraw() {
    if (this.containerEl.isShown() && !this.containerEl.contains(document.activeElement)) this.display();
  }

  override display() {
    const { containerEl } = this;
    containerEl.empty();
    const me = this.plugin.me();
    settingsIntro(
      containerEl,
      "Odd Identity",
      "Lets your teammates know who you are: your name and colour on your comments, your changes and the notes you have open."
    );

    new Setting(containerEl).setName("Team").setHeading();
    const people = this.plugin.store.all();
    if (!people.length) new Setting(containerEl).setDesc("Nobody has a profile yet.");
    for (const p of people) {
      const details = [p.email, p.github && `@${p.github}`].filter(Boolean).join(" · ");
      new Setting(containerEl).setName(personName(p)).setDesc(p.id === me?.id ? `You · ${details}` : details);
    }

    settingsSection(containerEl, "mine");
    if (!me) {
      new Setting(containerEl)
        .setName("Your profile")
        .setDesc(
          "Not set up yet. Your teammates see your name and colour on comments, on changes and on the notes you have open."
        )
        .addButton((b) =>
          b
            .setButtonText("Set up")
            .setCta()
            .onClick(() => void this.plugin.setUp())
        );
    } else {
      const draft: Draft = { ...me };
      const save = debounce(
        () => {
          if (!draft.name) return;
          void this.plugin.saveMe({ ...draft, id: me.id }).catch((e: unknown) => {
            console.error("[odd-identity] couldn't save the profile", e);
            new Notice("Couldn't save your profile. Try again; if it keeps failing, restart Obsidian.");
          });
        },
        600,
        true
      );
      renderProfileForm(containerEl, draft, save);
      new Setting(containerEl)
        .setName("Not you?")
        .setDesc("Use another team profile on this computer. Yours stays in the team list.")
        .addButton((b) =>
          b.setButtonText("Switch profile").onClick(() => {
            this.plugin.forgetMe();
            this.display();
            void this.plugin.setUp();
          })
        );
    }
  }
}
