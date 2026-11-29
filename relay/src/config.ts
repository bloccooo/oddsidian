import path from "node:path";

export interface Config {
  port: number;
  dataDir: string;
  /** owner/name of the monorepo whose releases hold plugin builds. */
  githubRepo: string;
  /** Read-only token able to read releases of githubRepo (needed if the repo is private). */
  githubToken: string;
  /** Shared bearer token(s) for teammates, comma-separated to allow rotation. */
  teamTokens: string[];
  /** How long the release list is cached (ms). */
  registryTtlMs: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const teamTokens = (env.TEAM_TOKEN ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  if (teamTokens.length === 0) throw new Error("TEAM_TOKEN is required");
  if (teamTokens.some((t) => t.length < 24)) throw new Error("TEAM_TOKEN values must be at least 24 characters");
  return {
    port: Number(env.PORT ?? 8787),
    dataDir: path.resolve(env.DATA_DIR ?? "./data"),
    githubRepo: env.GITHUB_REPO ?? "bloccooo/oddsidian",
    githubToken: env.GITHUB_TOKEN ?? "",
    teamTokens,
    registryTtlMs: Number(env.REGISTRY_TTL_MS ?? 60_000)
  };
}
