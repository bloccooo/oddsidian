import { serve } from "@hono/node-server";
import path from "node:path";
import { PRESENCE_LIMITS } from "@oddsidian/shared";
import { WebSocketServer } from "ws";
import { createApp } from "./app";
import { loadConfig } from "./config";
import { GitHubReleases } from "./github";
import { PresenceHubs } from "./presence";
import { PluginRegistry } from "./registry";
import { VaultMirror } from "./vault-mirror";

const config = loadConfig();
const registry = new PluginRegistry(
  new GitHubReleases(config.githubRepo, config.githubToken),
  path.join(config.dataDir, "plugins"),
  config.registryTtlMs
);
const vaults = config.vaults.map((v) => new VaultMirror(v, path.join(config.dataDir, "vaults")));
const presence = new PresenceHubs(config.vaults);
const app = createApp({ registry, teamTokens: config.teamTokens, vaults, presence });
setInterval(() => presence.tick(), 5_000).unref();

const wss = new WebSocketServer({ noServer: true, maxPayload: PRESENCE_LIMITS.messageBytes });
const opts = { fetch: app.fetch, port: config.port, hostname: "0.0.0.0", websocket: { server: wss } };
const server = serve(opts, (info) => {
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
