import {
  EXPLORER_BADGES_CHANGED,
  type ExplorerDecorations,
  RELAY_CHANGED,
  type RelayConnection,
  SHARES_DIR,
  type Share,
  type VaultStatus,
  isHiddenPath,
  newShareToken,
  sharePath,
  shareUrl
} from "@oddsidian/shared";
import { identityApi } from "@oddsidian/shared/identity";
import { callPlugins, openPluginSettings, pluginMethod, relayConnection, singleLeaf } from "@oddsidian/shared/obsidian";
import {
  type EventRef,
  FileView,
  type Menu,
  Notice,
  Plugin,
  type TAbstractFile,
  TFolder,
  debounce,
  setIcon
} from "obsidian";
import { shareDecorations } from "./explorer";
import { confirmModal, editShareDialog } from "./modals";
import { publishNow, relayStatus } from "./relay";
import { DEFAULT_SETTINGS, type ShareSettings, ShareSettingTab } from "./settings";
import { type Adapter, ShareStore } from "./store";
import { SHARES_VIEW_TYPE, SharesView } from "./view";

const RESCAN_MS = 30_000;
const MANAGER_ID = "odd-manager";

type PushFiles = (paths: string[], message: string) => Promise<boolean>;

export default class SharePlugin extends Plugin {
  override settings: ShareSettings = DEFAULT_SETTINGS;
  store!: ShareStore;
  /** Last answer of the relay about this vault (shown in the settings), null until asked. */
  relayState: { status: VaultStatus | null; error: string | null; checkedAt: number } | null = null;
  private unloaded = false;
  private headerActions = new Map<FileView, HTMLElement>();

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ShareSettings> | null) };
    this.store = new ShareStore(this.app.vault.adapter as unknown as Adapter);
    this.addSettingTab(new ShareSettingTab(this.app, this));
    this.registerView(SHARES_VIEW_TYPE, (leaf) => new SharesView(leaf, this));

    this.addRibbonIcon("cloud", "Shares", () => void this.openPanel());
    this.addCommand({ id: "open-panel", name: "Show shares", callback: () => void this.openPanel() });
    this.addCommand({
      id: "share-file",
      name: "Share this file…",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file) return false;
        if (!checking) void this.shareItems([file.path]);
        return true;
      }
    });

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file.path === "/" || isHiddenPath(file.path)) return;
        this.fileMenu(menu, file);
      })
    );
    this.registerEvent(
      this.app.workspace.on("files-menu", (menu, files) => {
        const paths = files.map((f) => f.path).filter((p) => p !== "/" && !isHiddenPath(p));
        if (paths.length === 0) return;
        menu.addItem((item) =>
          item
            .setTitle(`Share ${paths.length} items…`)
            .setIcon("share-2")
            .onClick(() => void this.shareItems(paths))
        );
      })
    );

    // Moving a shared file or folder on this computer keeps it shared.
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        void this.store.renamed(oldPath, file.path).catch((e) => console.error("[odd-share]", e));
      })
    );

    this.register(this.store.onChange(() => this.refreshUi()));
    // Teammates' shares arrive with a git pull, outside Obsidian's index (dot-folder).
    // "raw" is a private vault event fired for every file change, dot-folders included.
    const vaultEvents = this.app.vault as unknown as { on(name: string, cb: (p: unknown) => void): EventRef };
    this.registerEvent(
      vaultEvents.on("raw", (path) => {
        if (typeof path === "string" && path.startsWith(`${SHARES_DIR}/`)) void this.store.scan();
      })
    );
    this.registerDomEvent(window, "focus", () => void this.store.scan());
    this.registerInterval(window.setInterval(() => void this.store.scan(), RESCAN_MS));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.renderHeaderActions()));
    this.registerEvent(this.app.workspace.on("file-open", () => this.renderHeaderActions()));

    this.app.workspace.onLayoutReady(() => void this.store.scan().then(() => this.refreshUi()));
  }

  override onunload() {
    this.unloaded = true;
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    for (const el of this.headerActions.values()) el.remove();
    this.headerActions.clear();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  // ------------------------------------------------------------ hooks called by other Odd plugins

  /** File list badges, drawn by Odd Explorer. */
  oddExplorerBadges(): ExplorerDecorations {
    return shareDecorations(this.unloaded ? [] : this.store.sharedPaths());
  }

  /** Odd Git Sync pushed something: ask the relay to publish it (no webhook needed). */
  oddPushed() {
    if (this.connection()) this.publishSoon();
  }

  /** Odd Manager's relay settings changed. */
  oddRelayChanged() {
    this.relayState = null;
    this.refreshUi();
  }

  private publishSoon = debounce(() => void this.publishNow(false), 1500, true);

  // ------------------------------------------------------------ relay

  connection(): RelayConnection | null {
    return relayConnection(this.app);
  }

  /** The share's public link, or null while relay features aren't set up. */
  linkFor(share: Share): string | null {
    const c = this.connection();
    return c ? shareUrl(c.url, c.vault, share) : null;
  }

  openRelaySettings() {
    openPluginSettings(this.app, MANAGER_ID);
  }

  async copyLink(share: Share) {
    const link = this.linkFor(share);
    if (!link) {
      new Notice("Turn on relay features in Settings → Odd Manager → Relay to get links.");
      return;
    }
    await navigator.clipboard.writeText(link);
    new Notice(`Link to “${share.name}” copied.`);
  }

  /** Asks the relay to fetch the latest pushed version. Quiet unless `loud`. */
  async publishNow(loud: boolean): Promise<void> {
    const c = this.connection();
    if (!c) {
      if (loud) new Notice("Turn on relay features in Settings → Odd Manager → Relay first.");
      return;
    }
    if (loud) new Notice("Publishing…");
    try {
      const status = await publishNow(c);
      this.relayState = { status, error: status.error, checkedAt: Date.now() };
      if (loud) {
        new Notice(
          status.error ? `The relay couldn't get the vault: ${status.error}` : "Published: links show what's pushed."
        );
      }
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      this.relayState = { status: null, error, checkedAt: Date.now() };
      if (loud) new Notice(`Couldn't publish: ${error}`, 10_000);
    }
    this.refreshUi();
  }

  async checkRelay(): Promise<void> {
    const c = this.connection();
    if (!c) return;
    try {
      const status = await relayStatus(c);
      this.relayState = { status, error: status.error, checkedAt: Date.now() };
    } catch (e) {
      this.relayState = { status: null, error: e instanceof Error ? e.message : String(e), checkedAt: Date.now() };
    }
    this.refreshUi();
  }

  /**
   * Pushes the changed share files right away (only them) through Odd Git Sync, then asks the
   * relay to publish. Shared pages themselves appear as last pushed.
   */
  private async push(files: string[], message: string) {
    const pushFiles = pluginMethod<PushFiles>(this.app, "oddPushFiles");
    if (!pushFiles) {
      new Notice("Saved. Sync to publish the change (Odd Git Sync isn't on).");
      return;
    }
    const ok = await pushFiles(files, message);
    // oddPushed() publishes after the push; without relay features there's nothing to do.
    if (ok && !this.connection()) new Notice("Turn on relay features in Settings → Odd Manager → Relay to get links.");
  }

  // ------------------------------------------------------------ actions

  private me(): string {
    return identityApi(this.app)?.me()?.id ?? "";
  }

  /** "Share…": the share dialog with these items; then push, copy the link, show it in the panel. */
  async shareItems(paths: string[]) {
    const name = paths.length === 1 ? paths[0]!.split("/").pop()!.replace(/\.md$/, "") : "";
    const draft = await editShareDialog(this.app, null, { name, paths });
    if (!draft) return;
    const share = await this.store.create(draft.name, draft.paths, this.me(), draft.expires);
    if (this.linkFor(share)) await this.copyLink(share);
    void this.openPanel([share.slug]);
    await this.push([sharePath(share.slug)], `Share ${share.name}`);
  }

  /** "Settings" of a share in the panel: same dialog, plus "New link". */
  async editShare(share: Share) {
    const draft = await editShareDialog(this.app, share);
    if (!draft) return;
    const res = await this.store.update(share.slug, (s) => ({
      ...s,
      name: draft.name,
      paths: draft.paths,
      expires: draft.expires,
      token: draft.newLink ? newShareToken() : s.token
    }));
    if (!res) return;
    if (draft.newLink) await this.copyLink(res.share);
    await this.push([res.file], `Update share ${res.share.name}`);
  }

  async deleteShare(share: Share) {
    const ok = await confirmModal(
      this.app,
      `Delete “${share.name}”?`,
      "The link stops working. The files themselves stay in the vault.",
      "Delete"
    );
    if (!ok) return;
    const file = await this.store.delete(share.slug);
    await this.push([file], `Stop sharing ${share.name}`);
  }

  // ------------------------------------------------------------ UI

  private fileMenu(menu: Menu, file: TAbstractFile) {
    const shares = this.store.containing(file.path);
    if (shares.length === 0) {
      const kind = file instanceof TFolder ? "folder" : "file";
      menu.addItem((item) =>
        item
          .setTitle(`Share ${kind}…`)
          .setIcon("share-2")
          .setSection("action")
          .onClick(() => void this.shareItems([file.path]))
      );
      return;
    }
    menu.addItem((item) =>
      item
        .setTitle("Show share")
        .setIcon("cloud")
        .setSection("action")
        .onClick(() => void this.openPanel(shares.map((s) => s.share.slug)))
    );
    for (const { share } of shares) {
      menu.addItem((item) =>
        item
          .setTitle(shares.length === 1 ? "Copy share link" : `Copy link: ${share.name}`)
          .setIcon("link")
          .setSection("action")
          .onClick(() => void this.copyLink(share))
      );
    }
  }

  /** Opens the Shares panel; `highlight` shares are scrolled to and flashed. */
  async openPanel(highlight: string[] = []) {
    const leaf = await singleLeaf(this.app, SHARES_VIEW_TYPE);
    if (!leaf) return;
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof SharesView) {
      leaf.view.render();
      leaf.view.highlight(highlight);
    }
  }

  refreshUi() {
    callPlugins(this.app, EXPLORER_BADGES_CHANGED);
    this.renderHeaderActions();
    for (const leaf of this.app.workspace.getLeavesOfType(SHARES_VIEW_TYPE)) {
      if (leaf.view instanceof SharesView) leaf.view.render();
    }
  }

  /**
   * A button in the header of every page: "Share this page", or once shared, a solid cloud
   * that opens the Shares panel on its share(s).
   */
  private renderHeaderActions() {
    const alive = new Set<FileView>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof FileView) || view.getViewType() === SHARES_VIEW_TYPE) return;
      alive.add(view);
      let el = this.headerActions.get(view);
      if (!el) {
        el = view.addAction("share-2", "Share this page", () => this.onHeaderAction(view));
        el.addClass("odd-share-header-action");
        this.headerActions.set(view, el);
      }
      el.toggle(Boolean(view.file));
      const shares = view.file ? this.store.containing(view.file.path) : [];
      const shared = shares.length > 0;
      if (el.hasClass("is-shared") !== shared || !el.firstChild) {
        el.empty();
        setIcon(el, shared ? "cloud" : "share-2");
      }
      el.toggleClass("is-shared", shared);
      el.setAttr(
        "aria-label",
        shared ? `Shared in ${shares.map((s) => `“${s.share.name}”`).join(", ")}` : "Share this page"
      );
    });
    for (const [view, el] of [...this.headerActions]) {
      if (!alive.has(view)) {
        el.remove();
        this.headerActions.delete(view);
      }
    }
  }

  private onHeaderAction(view: FileView) {
    const file = view.file;
    if (!file) return;
    const shares = this.store.containing(file.path);
    if (shares.length) void this.openPanel(shares.map((s) => s.share.slug));
    else void this.shareItems([file.path]);
  }
}
