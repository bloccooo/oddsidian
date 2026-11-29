// Vault names on the relay. One relay serves several team vaults, each under `/<vault>/…`
// (share site, later presence) and `/api/vaults/<vault>/…`. See SHARE-SITE.md §1.

export const VAULT_NAME_PATTERN = "[a-z0-9][a-z0-9-]{0,39}";
const VAULT_NAME_RE = new RegExp(`^${VAULT_NAME_PATTERN}$`);

/** First path segments the relay uses itself, so they can't be vault names. */
export const RESERVED_VAULT_NAMES: readonly string[] = ["api", "health", "ws", "s", "static", "assets"];

export function isValidVaultName(name: string): boolean {
  return VAULT_NAME_RE.test(name) && !RESERVED_VAULT_NAMES.includes(name);
}

/** Prefix of a vault's secret env vars on the relay: `cembro` → `VAULT_CEMBRO_`. */
export function vaultEnvPrefix(name: string): string {
  return `VAULT_${name.toUpperCase().replace(/-/g, "_")}_`;
}
