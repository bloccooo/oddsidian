import { isValidVaultName, vaultEnvNames } from "@oddsidian/shared";
import fs from "node:fs";
import path from "node:path";

export interface VaultConfig {
  /** URL segment and id: `/cembro/s/…`, `/api/vaults/cembro/…`. */
  name: string;
  /** HTTPS git URL of the vault repository (e.g. on Gitea). */
  repo: string;
  branch: string;
  /** Team token(s) for this vault: `<NAME>_VAULT_TEAM_TOKEN`, comma-separated for rotation. */
  tokens: string[];
  /** Read-only git token on the vault repo (`<NAME>_VAULT_REPO_GIT_TOKEN`), empty for public repos. */
  gitToken: string;
  /** Secret of the repo's push webhook (`<NAME>_VAULT_REPO_WEBHOOK_TOKEN`); empty = webhook disabled. */
  webhookSecret: string;
}

export interface Config {
  port: number;
  dataDir: string;
  /** owner/name of the monorepo whose releases hold plugin builds. */
  githubRepo: string;
  /** Global bearer token(s), registry only. Optional once every team uses a vault token. */
  teamTokens: string[];
  /** How long the release list is cached (ms). */
  registryTtlMs: number;
  vaults: VaultConfig[];
}

function tokenList(value: string | undefined, label: string): string[] {
  const tokens = (value ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.some((t) => t.length < 24)) throw new Error(`${label} values must be at least 24 characters`);
  return tokens;
}

/** Parses the vault list (`VAULTS_FILE`, JSON) and picks each vault's secrets from env. */
export function parseVaults(json: string, env: NodeJS.ProcessEnv): VaultConfig[] {
  const data = JSON.parse(json) as { vaults?: unknown };
  if (!Array.isArray(data.vaults)) throw new Error('vaults file: expected { "vaults": [...] }');
  const seen = new Set<string>();
  return data.vaults.map((raw: unknown, i) => {
    const v = (raw ?? {}) as Record<string, unknown>;
    const name = typeof v.name === "string" ? v.name : "";
    if (!isValidVaultName(name)) throw new Error(`vaults file: invalid or reserved vault name at #${i}: "${name}"`);
    if (seen.has(name)) throw new Error(`vaults file: duplicate vault "${name}"`);
    seen.add(name);
    if (typeof v.repo !== "string" || !/^https?:\/\//.test(v.repo)) {
      throw new Error(`vaults file: "${name}" needs an http(s) "repo" URL`);
    }
    const branch = v.branch === undefined ? "main" : v.branch;
    if (typeof branch !== "string" || !/^[\w./-]+$/.test(branch) || branch.startsWith("-")) {
      throw new Error(`vaults file: "${name}" has an invalid branch`);
    }
    const envNames = vaultEnvNames(name);
    const tokens = tokenList(env[envNames.teamToken], envNames.teamToken);
    if (tokens.length === 0) throw new Error(`${envNames.teamToken} is required for vault "${name}"`);
    return {
      name,
      repo: v.repo,
      branch,
      tokens,
      gitToken: env[envNames.repoGitToken] ?? "",
      webhookSecret: env[envNames.repoWebhookToken] ?? ""
    };
  });
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const teamTokens = tokenList(env.TEAM_TOKEN, "TEAM_TOKEN");
  const vaults = env.VAULTS_FILE ? parseVaults(fs.readFileSync(env.VAULTS_FILE, "utf8"), env) : [];
  if (teamTokens.length === 0 && vaults.length === 0) {
    throw new Error("Set TEAM_TOKEN or VAULTS_FILE (with <NAME>_VAULT_TEAM_TOKEN for each vault)");
  }
  return {
    port: Number(env.PORT ?? 8787),
    dataDir: path.resolve(env.DATA_DIR ?? "./data"),
    githubRepo: env.GITHUB_REPO ?? "bloccooo/oddsidian",
    teamTokens,
    registryTtlMs: Number(env.REGISTRY_TTL_MS ?? 60_000),
    vaults
  };
}
