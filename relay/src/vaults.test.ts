import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, createApp } from "./app";
import { tokenMatches, webhookSignatureOk } from "./auth";
import { type VaultConfig, loadConfig, parseVaults } from "./config";
import { GitHubReleases } from "./github";
import { PluginRegistry } from "./registry";
import { VaultMirror } from "./vault-mirror";

const CEMBRO = "c".repeat(32);
const OTHER = "o".repeat(32);
const SECRET = "hook-secret";

const tmp = (prefix: string) => fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), prefix));

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
      GIT_CONFIG_NOSYSTEM: "1"
    }
  }).trim();
}

/** A bare "Gitea" remote plus a working clone teammates push from. */
function remote() {
  const root = tmp("relay-git-");
  const bare = path.join(root, "remote.git");
  const work = path.join(root, "work");
  git(root, "init", "--quiet", "--bare", "--initial-branch=main", bare);
  git(root, "init", "--quiet", "--initial-branch=main", work);
  git(work, "remote", "add", "origin", bare);
  const commit = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    fs.writeFileSync(path.join(work, file), content);
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", `edit ${file}`);
    git(work, "push", "--quiet", "origin", "main");
    return git(work, "rev-parse", "HEAD");
  };
  return { root, bare, commit };
}

const vaultConfig = (name: string, repo: string, token: string): VaultConfig => ({
  name,
  repo,
  branch: "main",
  tokens: [token],
  gitToken: "",
  webhookSecret: SECRET
});

describe("vault config", () => {
  const env = { CEMBRO_VAULT_TEAM_TOKEN: CEMBRO, MY_GAME_VAULT_TEAM_TOKEN: OTHER, MY_GAME_VAULT_REPO_GIT_TOKEN: "gt" };

  it("reads vaults and their secrets from env", () => {
    const vaults = parseVaults(
      JSON.stringify({
        vaults: [
          { name: "cembro", repo: "https://git.example/b/cembro.git" },
          { name: "my-game", repo: "https://git.example/b/g.git", branch: "trunk" }
        ]
      }),
      env
    );
    expect(vaults).toEqual([
      {
        name: "cembro",
        repo: "https://git.example/b/cembro.git",
        branch: "main",
        tokens: [CEMBRO],
        gitToken: "",
        webhookSecret: ""
      },
      {
        name: "my-game",
        repo: "https://git.example/b/g.git",
        branch: "trunk",
        tokens: [OTHER],
        gitToken: "gt",
        webhookSecret: ""
      }
    ]);
  });

  it("rejects bad names, reserved names, duplicates, missing tokens and bad repos", () => {
    const parse = (vaults: unknown[]) => () => parseVaults(JSON.stringify({ vaults }), env);
    const repo = "https://git.example/x.git";
    expect(parse([{ name: "Cembro", repo }])).toThrow(/invalid or reserved/);
    expect(parse([{ name: "api", repo }])).toThrow(/invalid or reserved/);
    expect(
      parse([
        { name: "cembro", repo },
        { name: "cembro", repo }
      ])
    ).toThrow(/duplicate/);
    expect(parse([{ name: "nope", repo }])).toThrow(/NOPE_VAULT_TEAM_TOKEN is required/);
    expect(parse([{ name: "cembro", repo: "file:///etc" }])).toThrow(/http\(s\)/);
    expect(parse([{ name: "cembro", repo, branch: "--upload-pack=x" }])).toThrow(/branch/);
  });

  it("needs a global token or at least one vault", () => {
    expect(() => loadConfig({})).toThrow(/TEAM_TOKEN or VAULTS_FILE/);
    expect(loadConfig({ TEAM_TOKEN: OTHER }).vaults).toEqual([]);
  });
});

describe("auth helpers", () => {
  it("matches tokens", () => {
    expect(tokenMatches(CEMBRO, [OTHER, CEMBRO])).toBe(true);
    expect(tokenMatches("c", [CEMBRO])).toBe(false);
    expect(tokenMatches(CEMBRO, [])).toBe(false);
  });

  it("checks webhook signatures (Gitea and GitHub style)", () => {
    const sig = createHmac("sha256", SECRET).update("{}").digest("hex");
    expect(webhookSignatureOk(SECRET, "{}", sig)).toBe(true);
    expect(webhookSignatureOk(SECRET, "{}", `sha256=${sig}`)).toBe(true);
    expect(webhookSignatureOk(SECRET, "{ }", sig)).toBe(false);
    expect(webhookSignatureOk("", "{}", sig)).toBe(false);
    expect(webhookSignatureOk(SECRET, "{}", "zz")).toBe(false);
  });
});

describe("vault mirror", () => {
  it("clones, then follows pushes, and reports errors without losing the last good commit", async () => {
    const r = remote();
    const first = r.commit("Notes/a.md", "hello");
    const mirror = new VaultMirror(vaultConfig("cembro", r.bare, CEMBRO), path.join(r.root, "vaults"));

    await mirror.sync();
    expect(mirror.status()).toMatchObject({ head: first, error: null, syncing: false });
    expect(fs.readFileSync(path.join(mirror.dir, "Notes/a.md"), "utf8")).toBe("hello");

    const second = r.commit("Notes/a.md", "hello again");
    fs.writeFileSync(path.join(mirror.dir, "stray.txt"), "x");
    await mirror.sync();
    expect(mirror.status().head).toBe(second);
    expect(fs.readFileSync(path.join(mirror.dir, "Notes/a.md"), "utf8")).toBe("hello again");
    expect(fs.existsSync(path.join(mirror.dir, "stray.txt"))).toBe(false);

    fs.renameSync(r.bare, `${r.bare}.gone`);
    await mirror.sync();
    expect(mirror.status()).toMatchObject({ head: second, error: expect.stringMatching(/git fetch failed/) });
  }, 60_000);

  it("runs one pull at a time and one more if asked during a pull", async () => {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const fakeGit = async (args: string[]) => {
      if (args[0] === "clone") {
        calls++;
        if (calls === 1) await gate;
      }
      return "abc\n";
    };
    const root = tmp("relay-fake-");
    const mirror = new VaultMirror(vaultConfig("cembro", "https://x", CEMBRO), root, async (args) => {
      const out = await fakeGit(args);
      // The fake clone "creates" nothing, so every pull takes the clone path.
      if (args[0] === "clone") fs.mkdirSync(args.at(-1)!, { recursive: true });
      return out;
    });
    const a = mirror.sync();
    const b = mirror.sync();
    const c = mirror.sync();
    expect(mirror.status().syncing).toBe(true);
    release();
    await Promise.all([a, b, c]);
    expect(calls).toBe(2);
    expect(mirror.status()).toMatchObject({ head: "abc", syncing: false });
  });
});

describe("vault routes", () => {
  function setup() {
    const r = remote();
    r.commit("a.md", "v1");
    const vaultsDir = path.join(r.root, "vaults");
    const cembro = new VaultMirror(vaultConfig("cembro", r.bare, CEMBRO), vaultsDir);
    const other = new VaultMirror({ ...vaultConfig("other", r.bare, OTHER), webhookSecret: "" }, vaultsDir);
    const registry = new PluginRegistry(
      new GitHubReleases("o/r", async () => new Response(JSON.stringify({ plugins: {} }))),
      tmp("relay-reg-"),
      60_000
    );
    const app = createApp({ registry, teamTokens: [], vaults: [cembro, other], log: false });
    const req = (method: string, p: string, token?: string, init: RequestInit = {}) =>
      app.request(p, {
        method,
        ...init,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers }
      });
    const hook = (vault: string, payload: unknown, secret = SECRET) => {
      const body = JSON.stringify(payload);
      const sig = createHmac("sha256", secret).update(body).digest("hex");
      return req("POST", `/api/vaults/${vault}/webhook`, undefined, {
        body,
        headers: { "Content-Type": "application/json", "X-Gitea-Signature": sig }
      });
    };
    return { r, cembro, req, hook };
  }

  it("each vault token opens only its vault, and every vault token opens the registry", async () => {
    const { req } = setup();
    expect((await req("GET", "/api/vaults/cembro", CEMBRO)).status).toBe(200);
    expect((await req("GET", "/api/vaults/cembro", OTHER)).status).toBe(401);
    expect((await req("GET", "/api/vaults/cembro")).status).toBe(401);
    expect((await req("GET", "/api/vaults/nope", CEMBRO)).status).toBe(401);
    expect((await req("GET", "/api/registry", OTHER)).status).toBe(200);
    expect((await req("GET", "/api/registry")).status).toBe(401);
    expect((await req("GET", "/cembro")).status).toBe(404);
  });

  it("Publish now pulls and returns the new status", async () => {
    const { req, r } = setup();
    const head = r.commit("b.md", "new");
    const res = await req("POST", "/api/vaults/cembro/sync", CEMBRO);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "cembro", head, error: null });
  }, 60_000);

  it("webhook needs a valid signature and a push to the vault's branch", async () => {
    const { hook, cembro, r } = setup();
    expect((await hook("cembro", { ref: "refs/heads/main" }, "wrong")).status).toBe(401);
    expect((await hook("other", { ref: "refs/heads/main" }, "")).status).toBe(401);
    expect(await (await hook("cembro", { ref: "refs/heads/feature" })).json()).toEqual({ ignored: true });
    expect(cembro.status().syncing).toBe(false);

    // Too big: refused before anything reads it (the signature isn't even checked).
    expect((await hook("cembro", { ref: "refs/heads/main", pad: "x".repeat(MAX_BODY_BYTES) })).status).toBe(413);

    const head = r.commit("c.md", "pushed");
    expect((await hook("cembro", { ref: "refs/heads/main" })).status).toBe(202);
    expect(cembro.status().syncing).toBe(true);
    await cembro.sync();
    expect(cembro.status().head).toBe(head);
  }, 60_000);
});
