// The relay connection shared by every Odd plugin that talks to the relay (Odd Manager's
// registry, Odd Share, later Odd Presence). Odd Manager owns the settings (Settings → Odd
// Manager → Relay) and answers `oddRelay()`; plugins ask through `relayConnection(app)` in
// "@oddsidian/shared/obsidian". Pure: no Obsidian imports.

import { isValidVaultName } from "./vaults";

export interface RelayConnection {
  /** Base URL without trailing slash, e.g. `https://oddsidian.blocco.studio`. */
  url: string;
  /** This vault's name on the relay, e.g. `cembro`. */
  vault: string;
  /** The vault's team token (personal to the device). */
  token: string;
}

/** Name of the public method Odd Manager exposes; returns `RelayConnection | null`. */
export const RELAY_METHOD = "oddRelay";

/**
 * Name of the public method Odd Manager calls on every plugin when the relay settings change
 * (turned on/off, URL, vault or token edited). Implement it to reconnect or redraw.
 */
export const RELAY_CHANGED = "oddRelayChanged";

/** Trims and drops trailing slashes: `https://x.com/ ` → `https://x.com`. */
export function normalizeRelayUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

/**
 * Whether the relay URL is safe to send the team token to: https, or plain http only to this
 * computer (a relay run locally for testing). Plain http elsewhere would send the token and the
 * plugin code unencrypted.
 */
export function isSecureRelayUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(normalizeRelayUrl(url));
  } catch {
    return false;
  }
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

/** What's missing before relay features can work, in plain language; null when complete. */
export function relayProblem(c: { url: string; vault: string; token: string }): string | null {
  if (!/^https?:\/\/[^/]+/.test(normalizeRelayUrl(c.url))) return "Set the relay URL.";
  if (!isSecureRelayUrl(c.url)) return "The relay URL must start with https:// (http:// only works for localhost).";
  if (!isValidVaultName(c.vault.trim())) return "Set the vault name (lowercase letters, digits and dashes).";
  if (!c.token.trim()) return "Paste the team token.";
  return null;
}

export const VAULT_API_PATHS = {
  status: (vault: string) => `/api/vaults/${encodeURIComponent(vault)}`,
  sync: (vault: string) => `/api/vaults/${encodeURIComponent(vault)}/sync`
} as const;

/** Status of the relay's copy of a vault (`GET /api/vaults/:vault`). */
export interface VaultStatus {
  name: string;
  branch: string;
  /** Commit the relay currently serves, null before the first successful clone. */
  head: string | null;
  /** ISO time of the last successful pull. */
  pulledAt: string | null;
  /** Message of the last failed pull, null when the last pull worked. */
  error: string | null;
  syncing: boolean;
}

/** First 7 characters of a commit hash, like git shows it. */
export function shortCommit(hash: string): string {
  return hash.slice(0, 7);
}

/**
 * The relay's copy of the vault in one sentence, for settings tabs, e.g. "The relay has the vault
 * up to 1a2b3c4 (updated 04/12/2026, 10:12)."
 */
export function describeVaultStatus(st: VaultStatus): string {
  if (st.error) return `The relay can't get the vault from git: ${st.error}`;
  if (!st.head) return "The relay is still getting a first copy of the vault.";
  const when = st.pulledAt ? new Date(st.pulledAt).toLocaleString() : "?";
  return `The relay has the vault up to ${shortCommit(st.head)} (updated ${when}).`;
}
