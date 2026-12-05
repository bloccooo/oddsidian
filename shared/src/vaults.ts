// Vault names on the relay. One relay serves several team vaults, each under `/<vault>/…`
// (share site, later presence) and `/api/vaults/<vault>/…`. See SHARE-SITE.md §1.

export const VAULT_NAME_PATTERN = "[a-z0-9][a-z0-9-]{0,39}";
const VAULT_NAME_RE = new RegExp(`^${VAULT_NAME_PATTERN}$`);

/** First path segments the relay uses itself, so they can't be vault names. */
export const RESERVED_VAULT_NAMES: readonly string[] = ["api", "health", "ws", "s", "static", "assets"];

export function isValidVaultName(name: string): boolean {
  return VAULT_NAME_RE.test(name) && !RESERVED_VAULT_NAMES.includes(name);
}

/**
 * Env var names of a vault's secrets on the relay. `cembro` →
 * `CEMBRO_VAULT_TEAM_TOKEN`, `CEMBRO_VAULT_REPO_GIT_TOKEN`, `CEMBRO_VAULT_REPO_WEBHOOK_TOKEN`
 * (`my-game` → `MY_GAME_VAULT_…`).
 */
export function vaultEnvNames(name: string): { teamToken: string; repoGitToken: string; repoWebhookToken: string } {
  const prefix = `${name.toUpperCase().replace(/-/g, "_")}_VAULT_`;
  return {
    teamToken: `${prefix}TEAM_TOKEN`,
    repoGitToken: `${prefix}REPO_GIT_TOKEN`,
    repoWebhookToken: `${prefix}REPO_WEBHOOK_TOKEN`
  };
}
