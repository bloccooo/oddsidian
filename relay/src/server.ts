import { serve } from "@hono/node-server";
import path from "node:path";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { GitHubReleases } from "./github";
import { PluginRegistry } from "./registry";

const config = loadConfig();
const registry = new PluginRegistry(
  new GitHubReleases(config.githubRepo, config.githubToken),
  path.join(config.dataDir, "plugins"),
  config.registryTtlMs
);
const app = createApp({ registry, teamTokens: config.teamTokens });

const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  console.log(`relay listening on :${info.port} (releases from ${config.githubRepo})`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
