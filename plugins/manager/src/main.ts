import {
  API_PATHS,
  LOCKFILE_NAME,
  MANAGER_PLUGIN_ID,
  type PluginFile,
  type Registry,
  type TeamLockfile,
  compareVersions,
  parseLockfile,
  serializeLockfile
} from "@oddsidian/shared";
import { Notice, Platform, Plugin, type PluginManifest, requestUrl } from "obsidian";
import { DEFAULT_SETTINGS, type ManagerSettings, ManagerSettingTab } from "./settings";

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
}

export default class ManagerPlugin extends Plugin {
  override settings: ManagerSettings = DEFAULT_SETTINGS;
  token = "";
  registry: Registry | null = null;
  private running = false;

  override async onload() {
    this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<ManagerSettings> | null) };
    this.token = (this.app.loadLocalStorage(TOKEN_KEY) as string | null) ?? "";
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
  }

  saveToken(token: string) {
    this.token = token.trim();
    this.app.saveLocalStorage(TOKEN_KEY, this.token);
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

  // -------------------------------------------------------------------- relay

  private relayUrl(path: string) {
    const base = this.settings.relayUrl.trim().replace(/\/+$/, "");
    if (!base) throw new Error("Set the relay URL in Settings → Odd Manager.");
    return base + path;
  }

  private async get(path: string, allow404 = false) {
    const res = await requestUrl({
      url: this.relayUrl(path),
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
      throw: false
    });
    if (allow404 && res.status === 404) return null;
    if (res.status === 401 || res.status === 403) {
      throw new Error("The relay refused the team token. Check it in Settings → Odd Manager.");
    }
    if (res.status >= 400) throw new Error(`Relay error ${res.status} for ${path}`);
    return res;
  }

  async fetchRegistry(): Promise<Registry> {
    const res = await this.get(API_PATHS.registry);
    this.registry = res!.json as Registry;
    return this.registry;
  }

  private async download(id: string, version: string, file: PluginFile, optional = false) {
    const res = await this.get(API_PATHS.pluginFile(id, version, file), optional);
    return res ? res.text : null;
  }

  // -------------------------------------------------------------------- lock file

  async readLockfile(): Promise<TeamLockfile | null> {
    if (!(await this.app.vault.adapter.exists(this.lockPath))) return null;
    return parseLockfile(await this.app.vault.adapter.read(this.lockPath));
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
    const ids = new Set([...Object.keys(lock), ...Object.keys(this.registry?.plugins ?? {})]);
    ids.delete(MANAGER_PLUGIN_ID);
    const rows: PluginStatus[] = [];
    for (const id of [...ids].sort()) {
      rows.push({
        id,
        locked: lock[id],
        installed: await this.installedVersion(id),
        latest: this.registry?.plugins[id]?.latest,
        enabled: this.plugins.enabledPlugins.has(id)
      });
    }
    return rows;
  }

  // -------------------------------------------------------------------- install

  /** Make installed plugins match the lock file exactly. */
  async installFromLockfile(interactive: boolean) {
    if (this.running) return;
    this.running = true;
    try {
      const lock = await this.readLockfile();
      if (!lock) {
        if (interactive) new Notice(`No ${LOCKFILE_NAME} in this vault yet.`);
        return;
      }
      const changed: string[] = [];
      const desktopOnly: string[] = [];
      const failed: string[] = [];

      for (const [id, version] of Object.entries(lock)) {
        if (id === MANAGER_PLUGIN_ID || !id.startsWith(TEAM_PREFIX)) continue;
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
          failed.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }

      // Team plugins removed from the lock file get disabled (files are gitignored anyway).
      for (const id of Object.keys(this.plugins.manifests)) {
        if (id.startsWith(TEAM_PREFIX) && id !== MANAGER_PLUGIN_ID && !(id in lock) && this.plugins.plugins[id]) {
          await this.plugins.disablePlugin(id);
          changed.push(`${id} disabled`);
        }
      }

      if (changed.length) new Notice(`Team plugins updated: ${changed.join(", ")}`);
      if (desktopOnly.length) new Notice(`Works only on desktop: ${desktopOnly.join(", ")}`);
      if (failed.length) new Notice(`Some team plugins couldn't be installed:\n${failed.join("\n")}`, 15_000);
      if (interactive && !changed.length && !failed.length) new Notice("Team plugins are up to date.");
    } catch (e) {
      new Notice(`Odd Manager: ${e instanceof Error ? e.message : String(e)}`, 10_000);
    } finally {
      this.running = false;
    }
  }

  private async installVersion(id: string, version: string) {
    // Download everything first so a network failure never leaves a half-written plugin.
    const manifestText = await this.download(id, version, "manifest.json");
    const main = await this.download(id, version, "main.js");
    const styles = await this.download(id, version, "styles.css", true);
    const manifest = JSON.parse(manifestText!) as PluginManifest;
    if (manifest.id !== id || manifest.version !== version) {
      throw new Error(`release ${id} ${version} contains manifest for ${manifest.id} ${manifest.version}`);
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
        new Notice(`Lock file updated:\n${bumped.join("\n")}\n\nPush it so teammates get the update.`, 10_000);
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
    if (include) {
      const latest = this.registry?.plugins[id]?.latest;
      if (!latest) throw new Error(`${id} isn't published on the relay.`);
      lock[id] = latest;
    } else {
      delete lock[id];
    }
    await this.writeLockfile(lock);
    await this.installFromLockfile(false);
  }

  /** The manager is committed in the vault; updating it changes committed files. */
  async updateSelf(version: string) {
    await this.installVersion(MANAGER_PLUGIN_ID, version);
    new Notice(`Odd Manager ${version} downloaded. Reload Obsidian, then push the change so teammates get it.`, 10_000);
  }
}
