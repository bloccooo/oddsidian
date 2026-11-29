/**
 * The team lock file, committed in the vault at `.obsidian/team-plugins.json`.
 * Maps plugin id -> exact version, e.g. `{"odd-git-sync": "1.4.0"}`. Ids are namespaced `odd-*`.
 */
export type TeamLockfile = Record<string, string>;

export const LOCKFILE_NAME = "team-plugins.json";

/** The manager is committed into the vault and never installed from the lock file. */
export const MANAGER_PLUGIN_ID = "odd-manager";

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;

export function isValidPluginId(id: string): boolean {
  return ID_RE.test(id);
}

export function isValidVersion(version: string): boolean {
  return VERSION_RE.test(version);
}

/** Parse and validate a lock file. Throws a readable error on bad input. */
export function parseLockfile(raw: string): TeamLockfile {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`${LOCKFILE_NAME} is not valid JSON`);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${LOCKFILE_NAME} must be an object of {"plugin-id": "x.y.z"}`);
  }
  const out: TeamLockfile = {};
  for (const [id, version] of Object.entries(data)) {
    if (!isValidPluginId(id)) throw new Error(`Invalid plugin id in ${LOCKFILE_NAME}: "${id}"`);
    if (typeof version !== "string" || !isValidVersion(version)) {
      throw new Error(`Invalid version for "${id}" in ${LOCKFILE_NAME}: ${JSON.stringify(version)}`);
    }
    out[id] = version;
  }
  return out;
}

/** Stable, diff-friendly serialisation (sorted keys, trailing newline). */
export function serializeLockfile(lock: TeamLockfile): string {
  const sorted = Object.fromEntries(Object.entries(lock).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify(sorted, null, 2) + "\n";
}
