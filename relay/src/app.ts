import { isPluginFile } from "@oddsidian/shared";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import type { PluginRegistry } from "./registry";

const CONTENT_TYPES: Record<string, string> = {
  "manifest.json": "application/json; charset=utf-8",
  "main.js": "text/javascript; charset=utf-8",
  "styles.css": "text/css; charset=utf-8"
};

export function createApp(opts: { registry: PluginRegistry; teamTokens: string[]; log?: boolean }) {
  const app = new Hono();
  if (opts.log !== false) app.use(logger());

  app.get("/health", (c) => c.json({ ok: true }));

  app.use("/api/*", bearerAuth({ token: opts.teamTokens }));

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

  app.onError((err, c) => {
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json({ error: "internal error" }, 500);
  });

  return app;
}
