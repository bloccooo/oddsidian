import { serve } from "@hono/node-server";
import path from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { GitHubReleases } from "./github";
import { PluginRegistry } from "./registry";
import { VaultMirror } from "./vault-mirror";

const config = loadConfig();
const registry = new PluginRegistry(
  new GitHubReleases(config.githubRepo, config.githubToken),
  path.join(config.dataDir, "plugins"),
  config.registryTtlMs
);
const vaults = config.vaults.map((v) => new VaultMirror(v, path.join(config.dataDir, "vaults")));
const app = createApp({ registry, teamTokens: config.teamTokens, vaults });

const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  const names = vaults.map((v) => v.config.name).join(", ") || "none";
  console.log(`relay listening on :${info.port} (releases from ${config.githubRepo}; vaults: ${names})`);
});

// Clone or catch up every vault in the background; a failure is reported in its status.
for (const vault of vaults) void vault.sync();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
