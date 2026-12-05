import {
  API_PATHS,
  LOCKFILE_NAME,
  MANAGER_PLUGIN_ID,
  type PluginFile,
  RELAY_CHANGED,
  type Registry,
  type RelayConnection,
  type TeamLockfile,
  type VaultStatus,
  compareVersions,
  githubAssetUrl,
  githubRegistryUrl,
  isSecureRelayUrl,
  listedPluginIds,
  normalizeRelayUrl,
  parseLockfile,
  parseRegistry,
  relayProblem,
  retiredReason,
  serializeLockfile
} from "@oddsidian/shared";
import { callPlugins, loadLocal, relayRequest, relayVaultStatus, reviveAllLeaves } from "@oddsidian/shared/obsidian";
import { Notice, Platform, Plugin, type PluginManifest, debounce, requestUrl } from "obsidian";
import { DEFAULT_SETTINGS, type ManagerSettings, ManagerSettingTab, loadManagerSettings } from "./settings";

/** Obsidian's private plugin manager (not in the public typings). */
interface PrivatePlugins {
  manifests: Record<string, PluginManifest>;
  plugins: Record<string, Plugin>;
  enabledPlugins: Set<string>;
  loadManifests(): Promise<void>;
  enablePlugin(id: string): Promise<boolean>;
  disablePlugin(id: string): Promise<void>;
}

/** Only ids in our namespace are ever touched (installed, enabled or disabled). */
const TEAM_PREFIX = "odd-";
const TOKEN_KEY = "odd-manager:token";

export interface PluginStatus {
  id: string;
  locked?: string;
  installed?: string;
  latest?: string;
  enabled: boolean;
  /** Set for plugins we stopped publishing (why, in plain words): they can only be removed. */
  retired?: string;
}

export default class ManagerPlugin extends Plugin {
  override settings: ManagerSettings = DEFAULT_SETTINGS;
  token = "";
  registry: Registry | null = null;
  /** Version of itself the manager downloaded this session: it runs once Obsidian restarts. */
  selfUpdatedTo: string | null = null;
  private running = false;
  /** Another install was asked for while one was running: run again right after it. */
  private rerun = false;
  /** Set once we've told the user that downloads went to GitHub instead (reset when relay settings change). */
  private fellBack = false;

  override async onload() {
    this.settings = loadManagerSettings(await this.loadData());
    this.token = loadLocal(this.app, TOKEN_KEY, "");
    this.addSettingTab(new ManagerSettingTab(this.app, this));

    this.addCommand({
      id: "install",
      name: "Install/refresh team plugins from the lock file",
      callback: () => void this.installFromLockfile(true)
    });
    this.addCommand({
      id: "update-all",
      name: "Update all team plugins to latest (edits the lock file)",
      callback: () => void this.updateAll()
    });

    this.app.workspace.onLayoutReady(() => void this.installFromLockfile(false));
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.fellBack = false;
    this.relayChanged();
  }

  saveToken(token: string) {
    this.token = token.trim();
    this.app.saveLocalStorage(TOKEN_KEY, this.token);
    this.fellBack = false;
    this.relayChanged();
  }

  /** Tells the other plugins (Odd Share, later Odd Presence) once typing has settled. */
  private relayChanged = debounce(() => callPlugins(this.app, RELAY_CHANGED), 800, true);

  // ------------------------------------------------------------ public API (see shared/relay)

  /** The relay connection for the other Odd plugins; null when relay features are off or incomplete. */
  oddRelay(): RelayConnection | null {
    if (!this.settings.useRelay) return null;
    const c = { url: normalizeRelayUrl(this.settings.relayUrl), vault: this.settings.vault.trim(), token: this.token };
    return relayProblem(c) ? null : c;
  }

  /** What's missing for relay features, in plain language (null = ready or turned off). */
  relaySetupProblem(): string | null {
    if (!this.settings.useRelay) return null;
    return relayProblem({ url: this.settings.relayUrl, vault: this.settings.vault, token: this.token });
  }

  /** The relay's copy of this vault, to check the connection from the settings. */
  async vaultStatus(): Promise<VaultStatus> {
    const c = this.oddRelay();
    if (!c) throw new Error(this.relaySetupProblem() ?? "Relay features are off.");
    return relayVaultStatus(c);
  }

  private get plugins(): PrivatePlugins {
    return (this.app as unknown as { plugins: PrivatePlugins }).plugins;
  }

  private get lockPath() {
    return `${this.app.vault.configDir}/${LOCKFILE_NAME}`;
  }

  private pluginDir(id: string) {
    return `${this.app.vault.configDir}/plugins/${id}`;
  }

  // -------------------------------------------------------------------- downloads
  // With relay features on, plugins come through the relay (registry cached there). If the
  // relay can't be used (down, token refused, bad URL), or relay features are off: straight
  // from GitHub, where the relay gets them too (public repo, no token needed).

  /** Where plugins are downloaded from first, for the settings tab. */
  get downloadSource(): "relay" | "github" {
    return this.settings.useRelay ? "relay" : "github";
  }

  private relayUrl(path: string) {
    const base = normalizeRelayUrl(this.settings.relayUrl);
    if (!base) throw new Error("Set the relay URL in Settings → Odd Manager → Relay.");
    if (!isSecureRelayUrl(base)) throw new Error("The relay URL must start with https://.");
    return base + path;
  }

  private async getFromRelay(path: string, allow404 = false) {
    const res = await relayRequest({ url: this.relayUrl(""), token: this.token }, path, {
      allow: allow404 ? [404] : [],
      timeoutMs: 120_000 // plugin downloads can be big
    });
    return res.status === 404 ? null : res;
  }

  private async getFromGitHub(url: string, allow404 = false) {
    let res: Awaited<ReturnType<typeof requestUrl>>;
    try {
      // `throw: false` only covers HTTP errors: no network still throws (raw Electron text).
      res = await requestUrl({ url, headers: { Accept: "application/vnd.github+json" }, throw: false });
    } catch (e) {
      console.warn("[odd-manager] GitHub unreachable:", url, e);
      throw new Error("Couldn't reach GitHub. Check your internet connection.");
    }
    if (allow404 && res.status === 404) return null;
    if (res.status === 403 || res.status === 429) {
      throw new Error("GitHub says too many requests from this network. Try again in an hour.");
    }
    if (res.status >= 400) {
      console.warn(`[odd-manager] GitHub error ${res.status}:`, url);
      throw new Error(`GitHub couldn't send the files right now (error ${res.status}). Try again later.`);
    }
    return res;
  }

  /** From the relay when it's on and works, else from GitHub (telling the user once why). */
  private async get(relayPath: string, githubUrl: string, allow404 = false) {
    if (this.downloadSource === "relay") {
      try {
        return await this.getFromRelay(relayPath, allow404);
      } catch (e) {
        this.noteFallback(e);
      }
    }
    return this.getFromGitHub(githubUrl, allow404);
  }

  private noteFallback(e: unknown) {
    console.warn("[odd-manager] relay unusable, downloading from GitHub:", e);
    if (this.fellBack) return;
    this.fellBack = true;
    const why = e instanceof Error ? e.message : String(e);
    new Notice(`Couldn't use the relay, so team plugins come straight from GitHub for now.\n${why}`, 10_000);
  }

  async fetchRegistry(): Promise<Registry> {
    // Written by CI on every push to main (see shared/src/registry.ts): no GitHub API call.
    const res = await this.get(API_PATHS.registry, githubRegistryUrl());
    this.registry = parseRegistry(res!.json);
    return this.registry;
  }

  private async download(id: string, version: string, file: PluginFile, optional = false) {
    const res = await this.get(API_PATHS.pluginFile(id, version, file), githubAssetUrl(id, version, file), optional);
    return res ? res.text : null;
  }

  // -------------------------------------------------------------------- lock file

  async readLockfile(): Promise<TeamLockfile | null> {
    if (!(await this.app.vault.adapter.exists(this.lockPath))) return null;
    try {
      return parseLockfile(await this.app.vault.adapter.read(this.lockPath));
    } catch (e) {
      console.error("[odd-manager] lock file", e);
      throw new Error(
        "The list of team plugins in this vault is damaged, so nothing was installed. " +
          "Sync to get a teammate's copy, or ask whoever looks after the team plugins to fix it.",
        { cause: e }
      );
    }
  }

  async writeLockfile(lock: TeamLockfile) {
    await this.app.vault.adapter.write(this.lockPath, serializeLockfile(lock));
  }

  private async installedVersion(id: string): Promise<string | undefined> {
    const dir = this.pluginDir(id);
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(`${dir}/manifest.json`)) || !(await adapter.exists(`${dir}/main.js`))) return undefined;
    try {
      return (JSON.parse(await adapter.read(`${dir}/manifest.json`)) as PluginManifest).version;
    } catch {
      return undefined;
    }
  }

  async status(): Promise<PluginStatus[]> {
    const lock = (await this.readLockfile().catch(() => null)) ?? {};
    const installed = Object.keys(this.plugins.manifests);
    const ids = listedPluginIds(Object.keys(lock), Object.keys(this.registry?.plugins ?? {}), installed);
    const rows: PluginStatus[] = [];
    for (const id of ids) {
      if (id === MANAGER_PLUGIN_ID) continue;
      const retired = retiredReason(id);
      rows.push({
        id,
        locked: lock[id],
        installed: await this.installedVersion(id),
        latest: retired === undefined ? this.registry?.plugins[id]?.latest : undefined,
        enabled: this.plugins.enabledPlugins.has(id),
        retired
      });
    }
    return rows;
  }

  // -------------------------------------------------------------------- install

  /** Make installed plugins match the lock file exactly. */
  async installFromLockfile(interactive: boolean) {
    if (this.running) {
      // e.g. a plugin pinned during the startup install: it gets installed right after.
      this.rerun = true;
      if (interactive) new Notice("Team plugins are already being installed. They'll be checked again right after.");
      return;
    }
    this.running = true;
    try {
      const lock = await this.readLockfile();
      if (!lock) {
        if (interactive) new Notice("No team plugins are chosen for this vault yet.");
        return;
      }
      const changed: string[] = [];
      const desktopOnly: string[] = [];
      const failed: { id: string; why: string }[] = [];

      // Team plugins removed from the lock file, or retired, get disabled (files are gitignored anyway).
      // First, so a plugin that replaces a retired one never runs next to it.
      for (const id of Object.keys(this.plugins.manifests)) {
        const unwanted = !(id in lock) || retiredReason(id) !== undefined;
        if (id.startsWith(TEAM_PREFIX) && id !== MANAGER_PLUGIN_ID && unwanted && this.plugins.plugins[id]) {
          await this.plugins.disablePlugin(id);
          changed.push(`${id} disabled`);
        }
      }

      for (const [id, version] of Object.entries(lock)) {
        if (id === MANAGER_PLUGIN_ID || !id.startsWith(TEAM_PREFIX)) continue;
        // Retired plugins are never installed again; the settings table offers to remove them.
        if (retiredReason(id) !== undefined) continue;
        try {
          const installed = await this.installedVersion(id);
          const needsInstall = installed !== version;
          if (needsInstall) {
            await this.installVersion(id, version);
            changed.push(`${id} ${version}`);
          }
          const manifest = this.plugins.manifests[id];
          if (Platform.isMobile && manifest?.isDesktopOnly) {
            desktopOnly.push(manifest.name);
            continue;
          }
          const enabled = this.plugins.enabledPlugins.has(id) || Boolean(this.plugins.plugins[id]);
          if (needsInstall && enabled) await this.plugins.disablePlugin(id);
          if (needsInstall || !enabled) await this.plugins.enablePlugin(id);
        } catch (e) {
          console.error(`[odd-manager] ${id}`, e);
          failed.push({ id, why: e instanceof Error ? e.message : String(e) });
        }
      }

      if (changed.length) new Notice(`Team plugins updated: ${changed.join(", ")}.`);
      if (desktopOnly.length) new Notice(`Works only on desktop: ${desktopOnly.join(", ")}.`);
      if (failed.length) new Notice(failureText(failed), 15_000);
      if (interactive && !changed.length && !failed.length) new Notice("Team plugins are up to date.");
    } catch (e) {
      new Notice(`Odd Manager: ${e instanceof Error ? e.message : String(e)}`, 10_000);
    } finally {
      this.running = false;
      if (this.rerun) {
        this.rerun = false;
        void this.installFromLockfile(false);
      } else {
        // Tabs of team plugins restored before they were on (or while updating) show a ghost icon.
        void reviveAllLeaves(this.app);
      }
    }
  }

  private async installVersion(id: string, version: string) {
    // Download everything first so a network failure never leaves a half-written plugin.
    const manifestText = await this.download(id, version, "manifest.json");
    const main = await this.download(id, version, "main.js");
    const styles = await this.download(id, version, "styles.css", true);
    const manifest = JSON.parse(manifestText!) as PluginManifest;
    if (manifest.id !== id || manifest.version !== version) {
      console.error(`[odd-manager] ${id} ${version} contains the manifest of ${manifest.id} ${manifest.version}`);
      throw new Error(
        `${id} ${version} was published wrongly, so it wasn't installed. Tell whoever looks after the team plugins.`
      );
    }

    const dir = this.pluginDir(id);
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
    await adapter.write(`${dir}/main.js`, main!);
    if (styles !== null) await adapter.write(`${dir}/styles.css`, styles);
    else if (await adapter.exists(`${dir}/styles.css`)) await adapter.remove(`${dir}/styles.css`);
    // Manifest last: an interrupted install is detected as "not installed" next time.
    await adapter.write(`${dir}/manifest.json`, manifestText!);
    await this.plugins.loadManifests();
  }

  /** Bump every locked plugin to the latest published version, then install what's pinned. */
  async updateAll() {
    try {
      const registry = await this.fetchRegistry();
      const lock = (await this.readLockfile()) ?? {};
      const bumped: string[] = [];
      for (const id of Object.keys(lock)) {
        const latest = registry.plugins[id]?.latest;
        if (latest && compareVersions(latest, lock[id]!) > 0) {
          bumped.push(`${id} ${lock[id]} → ${latest}`);
          lock[id] = latest;
        }
      }
      if (bumped.length) {
        await this.writeLockfile(lock);
        new Notice(`Team plugins updated:\n${bumped.join("\n")}\n\nSync so teammates get the update.`, 10_000);
      }
      // Always end with the pinned versions installed, even when nothing was bumped.
      await this.installFromLockfile(true);
    } catch (e) {
      new Notice(`Odd Manager: ${e instanceof Error ? e.message : String(e)}`, 10_000);
    }
  }

  /** Add/remove a plugin from the lock file (pinning the latest version when adding). */
  async setLocked(id: string, include: boolean) {
    const lock = (await this.readLockfile()) ?? {};
    if (include && retiredReason(id) !== undefined) throw new Error(`${id} isn't used any more.`);
    if (include) {
      const latest = this.registry?.plugins[id]?.latest;
      if (!latest) throw new Error(`${id} isn't published yet.`);
      lock[id] = latest;
    } else {
      delete lock[id];
    }
    await this.writeLockfile(lock);
    await this.installFromLockfile(false);
  }

  /** A retired plugin: unpin it, turn it off and delete its files (they're gitignored). */
  async removeRetired(id: string) {
    if (retiredReason(id) === undefined || !id.startsWith(TEAM_PREFIX)) return;
    const lock = await this.readLockfile();
    const wasPinned = !!lock && id in lock;
    if (lock && wasPinned) {
      delete lock[id];
      await this.writeLockfile(lock);
    }
    if (this.plugins.plugins[id] || this.plugins.enabledPlugins.has(id)) await this.plugins.disablePlugin(id);
    const dir = this.pluginDir(id);
    if (await this.app.vault.adapter.exists(dir)) await this.app.vault.adapter.rmdir(dir, true);
    delete this.plugins.manifests[id];
    new Notice(wasPinned ? `${id} removed. Sync so teammates lose it too.` : `${id} removed.`);
  }

  /** The manager is committed in the vault; updating it changes committed files. */
  async updateSelf(version: string) {
    await this.installVersion(MANAGER_PLUGIN_ID, version);
    this.selfUpdatedTo = version;
    new Notice(`Odd Manager ${version} downloaded. Restart Obsidian to start using it.`, 10_000);
  }

  /**
   * Reloads the Obsidian window, the same as the "Reload app without saving" command: every
   * plugin starts again from the files on disk, so the new manager runs. Notes are saved as you
   * type, so nothing is lost.
   */
  restartObsidian() {
    window.location.reload();
  }
}

/** One plain sentence when every plugin failed for the same reason (usually: offline). */
function failureText(failed: { id: string; why: string }[]): string {
  const reasons = new Set(failed.map((f) => f.why));
  if (reasons.size === 1) {
    return (
      `Team plugins couldn't be installed: ${failed[0]!.why}\n` +
      "They'll be installed the next time Obsidian starts, or with Install now in Settings → Odd Manager."
    );
  }
  return `Some team plugins couldn't be installed:\n${failed.map((f) => `${f.id}: ${f.why}`).join("\n")}`;
}
