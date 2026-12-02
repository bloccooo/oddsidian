import { PRESENCE_CLOSE, isPluginFile } from "@oddsidian/shared";
import { upgradeWebSocket } from "@hono/node-server";
import { type Context, Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { tokenMatches, webhookSignatureOk } from "./auth";
import type { HubSocket, PresenceHubs } from "./presence";
import type { PluginRegistry } from "./registry";
import { ShareSite } from "./site/site";
import type { VaultMirror } from "./vault-mirror";

const CONTENT_TYPES: Record<string, string> = {
  "manifest.json": "application/json; charset=utf-8",
  "main.js": "text/javascript; charset=utf-8",
  "styles.css": "text/css; charset=utf-8"
};

export function createApp(opts: {
  registry: PluginRegistry;
  /** Global tokens (registry only). */
  teamTokens: string[];
  vaults?: VaultMirror[];
  /** Presence hubs (WebSocket route); omitted in tests that don't need it. */
  presence?: PresenceHubs;
  log?: boolean;
}) {
  const app = new Hono();
  if (opts.log !== false) app.use(logger());
  const vaults = new Map((opts.vaults ?? []).map((v) => [v.config.name, v]));
  // The registry is shared by every vault: any vault's token opens it.
  const registryTokens = [...opts.teamTokens, ...[...vaults.values()].flatMap((v) => v.config.tokens)];

  app.get("/health", (c) => c.json({ ok: true }));

  // ---- Plugin registry ----
  const registryAuth = bearerAuth({ verifyToken: (token) => tokenMatches(token, registryTokens) });
  app.use("/api/registry", registryAuth);
  app.use("/api/plugins/*", registryAuth);

  app.get("/api/registry", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await opts.registry.registry());
  });

  app.get("/api/plugins/:id/:version/:file", async (c) => {
    const { id, version, file } = c.req.param();
    if (!isPluginFile(file)) return c.json({ error: "unknown file" }, 404);
    const data = await opts.registry.file(id, version, file);
    if (!data) return c.json({ error: "not found" }, 404);
    return c.body(new Uint8Array(data), 200, {
      "Content-Type": CONTENT_TYPES[file]!,
      // Versions are immutable.
      "Cache-Control": "private, max-age=31536000, immutable"
    });
  });

  // ---- Vaults ----
  // Unknown vault and wrong token look the same (401), so vault names can't be probed.
  const vaultAuth = bearerAuth({
    verifyToken: (token, c) => {
      const vault = vaults.get(c.req.param("vault") ?? "");
      return !!vault && tokenMatches(token, vault.config.tokens);
    }
  });
  /** The route's vault; only call after vaultAuth, which rejects unknown names. */
  const vaultOf = (c: Context) => vaults.get(c.req.param("vault") ?? "")!;
  const noStore = { "Cache-Control": "no-store" };

  app.get("/api/vaults/:vault", vaultAuth, (c) => c.json(vaultOf(c).status(), 200, noStore));

  // "Publish now": pull and answer once the relay serves the latest commit.
  app.post("/api/vaults/:vault/sync", vaultAuth, async (c) => {
    const vault = vaultOf(c);
    await vault.sync();
    const status = vault.status();
    return c.json(status, status.error ? 502 : 200, noStore);
  });

  // Gitea push webhook (Settings → Webhooks → Gitea, content type JSON, same secret).
  app.post("/api/vaults/:vault/webhook", async (c) => {
    const vault = vaults.get(c.req.param("vault"));
    const body = await c.req.text();
    const signature = c.req.header("X-Gitea-Signature") ?? c.req.header("X-Hub-Signature-256");
    if (!vault || !webhookSignatureOk(vault.config.webhookSecret, body, signature)) {
      return c.json({ error: "unauthorized" }, 401);
    }
    let ref: unknown;
    try {
      ref = (JSON.parse(body) as { ref?: unknown }).ref;
    } catch {
      return c.json({ error: "invalid JSON" }, 400);
    }
    if (ref !== `refs/heads/${vault.config.branch}`) return c.json({ ignored: true });
    void vault.sync();
    return c.json({ accepted: true }, 202);
  });

  // ---- Presence (WebSocket). Auth is the first message: browsers can't send headers here.
  const presence = opts.presence;
  if (presence) {
    app.get(
      "/api/vaults/:vault/presence",
      upgradeWebSocket((c) => {
        const hub = presence.get(c.req.param("vault") ?? "");
        let sock: HubSocket | null = null;
        return {
          onOpen(_event, ws) {
            if (!hub) return ws.close(PRESENCE_CLOSE.unauthorized, "unauthorized");
            sock = { send: (text) => ws.send(text), close: (code, reason) => ws.close(code, reason) };
            hub.open(sock);
          },
          onMessage(event, ws) {
            if (!hub || !sock) return;
            if (typeof event.data !== "string") return ws.close(PRESENCE_CLOSE.badMessage, "text only");
            hub.message(sock, event.data);
          },
          onClose() {
            if (hub && sock) hub.close(sock);
          },
          onError() {
            if (hub && sock) hub.close(sock);
          }
        };
      })
    );
  }

  // ---- Share site: /<vault>/s/<slug>-<token>/… (after /api and /health) ----
  new ShareSite(vaults).register(app);

  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
