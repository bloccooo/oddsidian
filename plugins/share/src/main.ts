import {
  RELAY_CHANGED,
  type RelayConnection,
  SHARES_DIR,
  type Share,
  type VaultStatus,
  addPath,
  isHiddenPath,
  newShareToken,
  shareUrl
} from "@oddsidian/shared";
import { identityApi } from "@oddsidian/shared/identity";
import { openPluginSettings, pluginMethod, relayConnection, singleLeaf } from "@oddsidian/shared/obsidian";
import {
  type EventRef,
  FileView,
  Menu,
  Notice,
  Plugin,
  type TAbstractFile,
  TFolder,
  debounce,
  setIcon
} from "obsidian";
import { ExplorerBadges } from "./explorer";
import { NEW_SHARE, askText, confirmModal, pickShare } from "./modals";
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
  /** Last answer of the relay about this vault (shown in the panel), null until asked. */
  relayState: { status: VaultStatus | null; error: string | null; checkedAt: number } | null = null;
  private badges!: ExplorerBadges;
  private headerActions = new Map<FileView, HTMLElement>();

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ShareSettings> | null) };
    this.store = new ShareStore(this.app.vault.adapter as unknown as Adapter);
    this.badges = new ExplorerBadges();
    this.addSettingTab(new ShareSettingTab(this.app, this));
    this.registerView(SHARES_VIEW_TYPE, (leaf) => new SharesView(leaf, this));

    this.addRibbonIcon("globe", "Shares", () => void this.openPanel());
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
    this.addCommand({ id: "publish-now", name: "Publish shares now", callback: () => void this.publishNow(true) });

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
            .setIcon("globe")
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
    this.badges?.destroy();
    for (const el of this.headerActions.values()) el.remove();
    this.headerActions.clear();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  // ------------------------------------------------------------ hooks called by other Odd plugins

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

  /** "Share…": add these paths to an existing share or a new one, then push and copy the link. */
  async shareItems(paths: string[]) {
    await this.store.scan();
    const what = paths.length === 1 ? `“${paths[0]!.split("/").pop()}”` : `${paths.length} items`;
    const choice = await pickShare(this.app, this.store.all(), what);
    if (!choice) return;
    let share: Share;
    if (choice === NEW_SHARE) {
      const suggested = paths.length === 1 ? paths[0]!.split("/").pop()!.replace(/\.md$/, "") : "";
      const name = await askText(this.app, "New share", "Name", suggested, "Share");
      if (!name) return;
      share = await this.store.create(name, paths, this.me());
      await this.push([`${SHARES_DIR}/${share.slug}.json`], `Share ${share.name}`);
    } else {
      const res = await this.store.update(choice.slug, (s) => ({
        ...s,
        paths: paths.reduce((acc, p) => addPath(acc, p), s.paths)
      }));
      if (!res) return;
      share = res.share;
      await this.push([res.file], `Share ${what} in ${share.name}`);
    }
    if (this.linkFor(share)) await this.copyLink(share);
    void this.openPanel(share.slug);
  }

  async removePath(slug: string, path: string) {
    const res = await this.store.update(slug, (s) => ({ ...s, paths: s.paths.filter((p) => p !== path) }));
    if (res) await this.push([res.file], `Stop sharing ${path.split("/").pop()} in ${res.share.name}`);
  }

  async rename(share: Share) {
    const name = await askText(this.app, "Rename share", "Name", share.name, "Rename");
    if (!name || name === share.name) return;
    const res = await this.store.update(share.slug, (s) => ({ ...s, name }));
    if (res) await this.push([res.file], `Rename share ${share.name} to ${name}`);
  }

  async setExpiry(share: Share, expires: string | null) {
    const res = await this.store.update(share.slug, (s) => ({ ...s, expires }));
    if (res) await this.push([res.file], `Share ${share.name}: ${expires ? `until ${expires}` : "no end date"}`);
  }

  async resetLink(share: Share) {
    const ok = await confirmModal(
      this.app,
      `New link for “${share.name}”?`,
      "The current link stops working. Send the new one to the people who should still see it.",
      "Make a new link"
    );
    if (!ok) return;
    const res = await this.store.update(share.slug, (s) => ({ ...s, token: newShareToken() }));
    if (!res) return;
    await this.push([res.file], `New link for ${share.name}`);
    await this.copyLink(res.share);
  }

  async deleteShare(share: Share) {
    const ok = await confirmModal(
      this.app,
      `Stop sharing “${share.name}”?`,
      "The link stops working. The files themselves stay in the vault.",
      "Stop sharing"
    );
    if (!ok) return;
    const file = await this.store.delete(share.slug);
    await this.push([file], `Stop sharing ${share.name}`);
  }

  // ------------------------------------------------------------ UI

  private fileMenu(menu: Menu, file: TAbstractFile) {
    const kind = file instanceof TFolder ? "folder" : "file";
    menu.addItem((item) =>
      item
        .setTitle(`Share ${kind}…`)
        .setIcon("globe")
        .setSection("action")
        .onClick(() => void this.shareItems([file.path]))
    );
    for (const { share, via } of this.store.containing(file.path)) {
      menu.addItem((item) =>
        item
          .setTitle(`Copy link: ${share.name}`)
          .setIcon("link")
          .setSection("action")
          .onClick(() => void this.copyLink(share))
      );
      if (via === file.path) {
        menu.addItem((item) =>
          item
            .setTitle(`Stop sharing in “${share.name}”`)
            .setIcon("globe-lock")
            .setSection("action")
            .onClick(() => void this.removePath(share.slug, file.path))
        );
      }
    }
  }

  async openPanel(focusSlug?: string) {
    const leaf = await singleLeaf(this.app, SHARES_VIEW_TYPE);
    if (!leaf) return;
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof SharesView) {
      if (focusSlug) leaf.view.focus(focusSlug);
      leaf.view.render();
    }
    void this.checkRelay();
  }

  refreshUi() {
    this.badges.update(this.store.sharedPaths());
    this.renderHeaderActions();
    for (const leaf of this.app.workspace.getLeavesOfType(SHARES_VIEW_TYPE)) {
      if (leaf.view instanceof SharesView) leaf.view.render();
    }
  }

  /** A globe in the header of pages that are shared: click → copy the link(s). */
  private renderHeaderActions() {
    const alive = new Set<FileView>();
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof FileView) || view.getViewType() === SHARES_VIEW_TYPE) return;
      alive.add(view);
      const shares = view.file ? this.store.containing(view.file.path) : [];
      let el = this.headerActions.get(view);
      if (!shares.length) {
        el?.remove();
        this.headerActions.delete(view);
        return;
      }
      if (!el) {
        el = view.addAction("globe", "Shared", (e) => this.headerMenu(view, e));
        el.addClass("odd-share-header-action");
        this.headerActions.set(view, el);
      }
      setIcon(el, "globe");
      const names = shares.map((s) => `“${s.share.name}”`).join(", ");
      el.setAttr("aria-label", `Shared in ${names}. Click to copy the link.`);
    });
    for (const [view, el] of [...this.headerActions]) {
      if (!alive.has(view)) {
        el.remove();
        this.headerActions.delete(view);
      }
    }
  }

  private headerMenu(view: FileView, e: MouseEvent) {
    const file = view.file;
    if (!file) return;
    const shares = this.store.containing(file.path);
    if (shares.length === 1) {
      void this.copyLink(shares[0]!.share);
      return;
    }
    const menu = new Menu();
    for (const { share } of shares) {
      menu.addItem((item) =>
        item
          .setTitle(`Copy link: ${share.name}`)
          .setIcon("link")
          .onClick(() => void this.copyLink(share))
      );
    }
    menu.addItem((item) =>
      item
        .setTitle("Show shares")
        .setIcon("globe")
        .onClick(() => void this.openPanel())
    );
    menu.showAtMouseEvent(e);
  }
}
