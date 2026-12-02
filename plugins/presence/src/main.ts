import {
  EXPLORER_BADGES_CHANGED,
  type ExplorerDecorations,
  PRESENCE_LIMITS,
  type PresenceState,
  type PresenceSummary,
  isClientId,
  newClientId,
  summarize
} from "@oddsidian/shared";
import { PRESENCE_CHANGED, type PresencePeople, identityApi, personDisplay } from "@oddsidian/shared/identity";
import { callPlugins, loadLocal, pluginMethod, relayConnection } from "@oddsidian/shared/obsidian";
import { FileView, Plugin, type WorkspaceWindow, debounce } from "obsidian";
import { Activity } from "./activity";
import { PresenceConnection, type Target, statusText } from "./connection";
import { type Who, personStatuses, presenceDecorations } from "./model";
import { PageDecorations } from "./page";
import { DEFAULT_SETTINGS, type PresenceSettings, PresenceSettingTab } from "./settings";

const CLIENT_KEY = "odd-presence:client";
const VISIBLE_KEY = "odd-presence:visible";
const SEE_YOURSELF_KEY = "odd-presence:seeYourself";
const INPUT_EVENTS = ["keydown", "mousedown", "wheel", "touchstart"] as const;

export default class PresencePlugin extends Plugin {
  override settings: PresenceSettings = DEFAULT_SETTINGS;
  /** Random id of this computer for this vault (the relay keeps one entry per computer). */
  client = "";
  connection!: PresenceConnection;
  activity!: Activity;
  summary: PresenceSummary | null = null;
  private page!: PageDecorations;
  private settingTab!: PresenceSettingTab;
  private unloaded = false;

  private readonly sendStateSoon = debounce(() => this.connection.setState(this.currentState()), 1000, true);
  private readonly refreshSoon = debounce(() => this.refresh(), 150, true);

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<PresenceSettings> | null) };
    const saved = loadLocal<string>(this.app, CLIENT_KEY, "");
    this.client = isClientId(saved) ? saved : newClientId();
    if (this.client !== saved) this.app.saveLocalStorage(CLIENT_KEY, this.client);

    this.settingTab = new PresenceSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
    this.page = new PageDecorations(this);

    this.activity = new Activity(
      () => this.settings.activeMinutes,
      () => this.sendStateSoon()
    );
    this.register(() => this.activity.destroy());
    this.listenForInput(window);
    this.registerEvent(this.app.workspace.on("window-open", (win: WorkspaceWindow) => this.listenForInput(win.win)));

    this.connection = new PresenceConnection({
      initialState: this.currentState(),
      onChange: () => this.refreshSoon()
    });
    this.register(() => this.connection.stop());

    const viewChanged = () => {
      this.sendStateSoon();
      this.page.render();
    };
    this.registerEvent(this.app.workspace.on("layout-change", viewChanged));
    this.registerEvent(this.app.workspace.on("active-leaf-change", viewChanged));
    this.registerEvent(this.app.workspace.on("file-open", viewChanged));
    this.registerEvent(this.app.vault.on("rename", () => this.sendStateSoon()));
    this.registerEvent(
      this.app.workspace.on("editor-change", (_editor, info) => this.page.userChanged(info.file?.path))
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        // Canvas, tables… have no editor event. A recent key/click tells it's this person's edit
        // (and not a git pull rewriting the file).
        if (this.app.workspace.getActiveFile()?.path !== file.path) return;
        if (Date.now() - this.activity.lastInput < 5_000) this.page.userChanged(file.path);
      })
    );
    this.registerDomEvent(window, "focus", () => this.connection.nudge());
    this.registerDomEvent(window, "online", () => this.connection.nudge());

    this.app.workspace.onLayoutReady(() => this.reconnect());
  }

  override onunload() {
    this.unloaded = true;
    this.page?.destroy();
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    callPlugins(this.app, PRESENCE_CHANGED);
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.activity.reset();
  }

  // ------------------------------------------------------------ personal settings (this computer)

  get visible(): boolean {
    return loadLocal<boolean>(this.app, VISIBLE_KEY, true) === true;
  }

  set visible(on: boolean) {
    this.app.saveLocalStorage(VISIBLE_KEY, on);
    this.reconnect();
  }

  get seeYourself(): boolean {
    return loadLocal<boolean>(this.app, SEE_YOURSELF_KEY, false) === true;
  }

  set seeYourself(on: boolean) {
    this.app.saveLocalStorage(SEE_YOURSELF_KEY, on);
    this.refresh();
  }

  // ------------------------------------------------------------ hooks called by other Odd plugins

  /** Odd Manager: relay settings changed. */
  oddRelayChanged() {
    this.reconnect();
  }

  /** Odd Identity: a profile changed (maybe mine, maybe a name/colour). */
  oddIdentityChanged() {
    this.reconnect();
    this.refresh();
  }

  /** Odd Git Sync: unsynced files changed. */
  oddSyncStateChanged() {
    this.sendStateSoon();
    this.refreshSoon();
  }

  /** File list avatars, drawn by Odd Explorer. */
  oddExplorerBadges(): ExplorerDecorations {
    return presenceDecorations(this.unloaded ? null : this.summary, (id) => this.who(id));
  }

  /** Odd Identity's people button. */
  oddPresencePeople(): PresencePeople | null {
    if (this.unloaded) return null;
    return {
      people: personStatuses(this.summary?.people ?? []),
      settingsTab: this.manifest.id,
      connection: this.statusLine()
    };
  }

  // ------------------------------------------------------------ internals

  statusLine(): string {
    return statusText(this.connection.status);
  }

  who(person: string): Who {
    const d = personDisplay(this.app, { id: person });
    return { name: d.name, initial: d.initial, color: d.color };
  }

  me(): string | null {
    return identityApi(this.app)?.me()?.id ?? null;
  }

  /** Connects with the current relay settings and profile, or explains why not. */
  reconnect() {
    if (!this.connection) return;
    const relay = relayConnection(this.app);
    if (!relay) return this.connection.configure(null, "Relay features are off or not set up (Odd Manager).");
    const identity = identityApi(this.app);
    if (!identity) return this.connection.configure(null, "Odd Identity is needed (it says who you are).");
    const me = identity.me();
    if (!me) return this.connection.configure(null, "Set up your profile first (Odd Identity).");
    const target: Target = { ...relay, client: this.client, person: me.id, visible: this.visible };
    this.connection.setState(this.currentState());
    this.connection.configure(target);
  }

  /** What this computer tells the others. */
  currentState(): PresenceState {
    const viewing = new Set<string>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (view instanceof FileView && view.file && view.containerEl.isShown()) viewing.add(view.file.path);
    });
    return {
      viewing: [...viewing].sort().slice(0, PRESENCE_LIMITS.viewing),
      active: this.activity?.active ?? true,
      dirty: this.localDirty().slice(0, PRESENCE_LIMITS.dirty)
    };
  }

  /** This computer's unsynced files (Odd Git Sync; none without it, e.g. on mobile). */
  localDirty(): string[] {
    try {
      const files = pluginMethod<() => string[]>(this.app, "oddUnsyncedFiles")?.() ?? [];
      return files.filter((p) => typeof p === "string" && p.length > 0 && p.length <= PRESENCE_LIMITS.pathLength);
    } catch {
      return [];
    }
  }

  /** Recompute what to show and tell everyone who draws it. */
  refresh() {
    if (this.unloaded) return;
    this.summary = summarize(this.connection.peers.values(), {
      client: this.client,
      me: this.me(),
      seeYourself: this.seeYourself,
      localDirty: this.localDirty()
    });
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    callPlugins(this.app, PRESENCE_CHANGED);
    this.page.render();
    this.settingTab.redrawLive();
  }

  private listenForInput(win: Window) {
    for (const type of INPUT_EVENTS) {
      this.registerDomEvent(win, type, this.activity.poke, { capture: true, passive: true });
    }
  }
}
