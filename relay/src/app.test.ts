import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "./app";
import { GitHubReleases } from "./github";
import { PluginRegistry } from "./registry";

const TOKEN = "t".repeat(32);

/** Fake GitHub API: two git-sync releases, one draft, one incomplete. */
function fakeFetch(calls: string[]): typeof fetch {
  const asset = (tag: string, name: string) => ({ name, url: `https://api.github.com/assets/${tag}/${name}` });
  const releases = [
    {
      tag_name: "odd-git-sync-0.1.0",
      draft: false,
      assets: ["manifest.json", "main.js"].map((n) => asset("odd-git-sync-0.1.0", n))
    },
    {
      tag_name: "odd-git-sync-0.10.0",
      draft: false,
      assets: ["manifest.json", "main.js", "styles.css"].map((n) => asset("odd-git-sync-0.10.0", n))
    },
    {
      tag_name: "odd-tables-1.0.0",
      draft: true,
      assets: ["manifest.json", "main.js"].map((n) => asset("odd-tables-1.0.0", n))
    },
    { tag_name: "odd-broken-1.0.0", draft: false, assets: [asset("odd-broken-1.0.0", "main.js")] }
  ];
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("/releases?")) return new Response(JSON.stringify(releases));
    const m = /assets\/([^/]+)\/(.+)$/.exec(url);
    if (m) return new Response(`content of ${m[1]}/${m[2]}`);
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
}

function setup() {
  const calls: string[] = [];
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "relay-"));
  const registry = new PluginRegistry(new GitHubReleases("o/r", "", fakeFetch(calls)), dir, 60_000);
  const app = createApp({ registry, teamTokens: [TOKEN], log: false });
  const get = (p: string, auth = true) => app.request(p, { headers: auth ? { Authorization: `Bearer ${TOKEN}` } : {} });
  return { calls, get };
}

describe("relay", () => {
  it("health is public, api needs the team token", async () => {
    const { get } = setup();
    expect((await get("/health", false)).status).toBe(200);
    expect((await get("/api/registry", false)).status).toBe(401);
  });

  it("lists usable releases with numeric version ordering", async () => {
    const { get } = setup();
    const body = await (await get("/api/registry")).json();
    expect(body).toEqual({
      plugins: { "odd-git-sync": { id: "odd-git-sync", versions: ["0.10.0", "0.1.0"], latest: "0.10.0" } }
    });
  });

  it("serves files and caches them on disk", async () => {
    const { get, calls } = setup();
    const r1 = await get("/api/plugins/odd-git-sync/0.10.0/main.js");
    expect(r1.status).toBe(200);
    expect(await r1.text()).toBe("content of odd-git-sync-0.10.0/main.js");
    const before = calls.length;
    await get("/api/plugins/odd-git-sync/0.10.0/main.js");
    expect(calls.length).toBe(before);
  });

  it("404s on unknown versions, files and traversal attempts", async () => {
    const { get } = setup();
    expect((await get("/api/plugins/odd-git-sync/0.1.0/styles.css")).status).toBe(404);
    expect((await get("/api/plugins/odd-git-sync/9.9.9/main.js")).status).toBe(404);
    expect((await get("/api/plugins/odd-git-sync/0.1.0/data.json")).status).toBe(404);
    expect((await get("/api/plugins/..%2F..%2Fetc/0.1.0/main.js")).status).toBe(404);
  });
});
