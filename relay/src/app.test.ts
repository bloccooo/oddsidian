import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createApp, maskShareTokens } from "./app";
import { GitHubReleases } from "./github";
import { PluginRegistry } from "./registry";

const TOKEN = "t".repeat(32);

/**
 * Fake GitHub: registry.json lists odd-git-sync 0.1.0 and 0.10.0 (only 0.10.0 has a styles.css);
 * release files live at their fixed download address.
 */
function fakeFetch(calls: string[]): typeof fetch {
  const files: Record<string, string[]> = {
    "odd-git-sync-0.1.0": ["manifest.json", "main.js"],
    "odd-git-sync-0.10.0": ["manifest.json", "main.js", "styles.css"]
  };
  const registry = {
    plugins: { "odd-git-sync": { id: "odd-git-sync", versions: ["0.1.0", "0.10.0"], latest: "0.1.0" } }
  };
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url === "https://github.com/o/r/releases/download/registry/registry.json") {
      return new Response(JSON.stringify(registry));
    }
    const m = /\/releases\/download\/([^/]+)\/([^/]+)$/.exec(url);
    if (m && files[m[1]!]?.includes(m[2]!)) return new Response(`content of ${m[1]}/${m[2]}`);
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

function setup() {
  const calls: string[] = [];
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "relay-"));
  const registry = new PluginRegistry(new GitHubReleases("o/r", fakeFetch(calls)), dir, 60_000);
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

  it("serves registry.json, versions in numeric order", async () => {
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

describe("registry.json", () => {
  function changing() {
    let body: string | null = JSON.stringify({ plugins: { "odd-a": { versions: ["0.1.0"] } } });
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/registry.json")) return body ? new Response(body) : new Response("down", { status: 502 });
      if (url.includes("/releases/download/odd-a-")) return new Response("js");
      return new Response("Not Found", { status: 404 });
    }) as typeof fetch;
    const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "relay-"));
    let t = 1_000_000;
    const registry = new PluginRegistry(new GitHubReleases("o/r", fetchImpl), dir, 60_000, () => t);
    return { registry, set: (b: string | null) => (body = b), wait: (ms: number) => (t += ms) };
  }

  it("finds a version published after the last read right away", async () => {
    const { registry, set, wait } = changing();
    expect((await registry.registry()).plugins["odd-a"]?.latest).toBe("0.1.0");
    set(JSON.stringify({ plugins: { "odd-a": { versions: ["0.1.0", "0.2.0"] } } }));
    // Asked for an unknown version: re-read before the minute is up (but not more than every 10 s).
    wait(11_000);
    expect(await registry.file("odd-a", "0.2.0", "main.js")).not.toBeNull();
    expect((await registry.registry()).plugins["odd-a"]?.latest).toBe("0.2.0");
  });

  it("keeps the last good list when GitHub is down", async () => {
    const { registry, set, wait } = changing();
    await registry.registry();
    set(null);
    wait(61_000);
    expect(await registry.file("odd-a", "9.9.9", "main.js")).toBeNull();
    expect((await registry.registry()).plugins["odd-a"]?.latest).toBe("0.1.0");
  });
});

describe("request log", () => {
  it("hides share-link secrets, keeps the rest", () => {
    const token = "x8f2k9q4m7c3h6wz";
    expect(maskShareTokens(`<-- GET /cembro/s/press-kit-${token}/Notes/A.md`)).toBe(
      "<-- GET /cembro/s/press-kit-****/Notes/A.md"
    );
    expect(maskShareTokens(`--> GET /cembro/s/press-kit-${token} \u001b[33m301\u001b[0m 2ms`)).toBe(
      "--> GET /cembro/s/press-kit-**** \u001b[33m301\u001b[0m 2ms"
    );
    expect(maskShareTokens("<-- GET /api/registry")).toBe("<-- GET /api/registry");
  });
});
