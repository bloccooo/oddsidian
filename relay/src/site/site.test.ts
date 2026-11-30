import { serializeShare } from "@oddsidian/shared";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import type { PluginRegistry } from "../registry";
import { VaultMirror } from "../vault-mirror";

const TOKEN = "abcdefghijklmnop";
const OTHER = "qrstuvwxyz234567";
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

const share = (slug: string, token: string, paths: string[], expires: string | null = null) =>
  serializeShare({
    slug,
    name: slug === "press-kit" ? "Press kit" : slug,
    token,
    access: "link",
    paths,
    expires,
    createdBy: "",
    createdAt: ""
  });

const KIT = `---
icon: 🚀
secret: do not show
---
# Intro

![[logo.png|200]] and ![](../Media/logo.png)
See [[Combat#Rules|the rules]], [[Secret]] and [md link](../Design/Combat.md).
==red:hot== ==blue-text:cool== ==plain==
Comment here [💬abc123]

> [!warning|green rocket] Careful
> Body text

- [ ] todo
- [x] done

![[Embedded]]
`;

const FILES: Record<string, string> = {
  ".shares/press-kit.json": share("press-kit", TOKEN, ["Press", "Design/Combat.md"]),
  ".shares/old.json": share("old", OTHER, ["Press"], "2000-01-01"),
  ".obsidian/plugins/odd-share/data.json": JSON.stringify({ siteName: "Blocco · Cembro" }),
  "Press/Kit.md": KIT,
  "Press/.hidden/x.md": "hidden",
  "Design/Combat.md": "# Rules\nHit things.\n",
  "Secret.md": "top secret",
  "Embedded.md": "Inside the embed ![[other.png]]",
  "Media/logo.png": "PNGDATA-0123456789",
  "Media/other.png": "OTHER",
  "Media/private.png": "PRIVATE"
};

describe("share site", () => {
  let app: ReturnType<typeof createApp>;
  let mirror: VaultMirror;
  let work: string;
  const base = `/cembro/s/press-kit-${TOKEN}/`;
  const get = (url: string, headers: Record<string, string> = {}) => app.request(url, { headers });

  beforeAll(async () => {
    const root = tmp("relay-site-");
    const bare = path.join(root, "remote.git");
    work = path.join(root, "work");
    git(root, "init", "--quiet", "--bare", "--initial-branch=main", bare);
    git(root, "init", "--quiet", "--initial-branch=main", work);
    git(work, "remote", "add", "origin", bare);
    for (const [file, content] of Object.entries(FILES)) {
      fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      fs.writeFileSync(path.join(work, file), content);
    }
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", "init");
    git(work, "push", "--quiet", "origin", "main");
    mirror = new VaultMirror(
      { name: "cembro", repo: bare, branch: "main", tokens: ["t".repeat(32)], gitToken: "", webhookSecret: "" },
      path.join(root, "data")
    );
    await mirror.sync();
    app = createApp({ registry: {} as PluginRegistry, teamTokens: [], vaults: [mirror], log: false });
  }, 60_000);

  it("lists the share's items with the site name", async () => {
    const res = await get(base);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const html = await res.text();
    expect(html).toContain("Blocco · Cembro");
    expect(html).toContain("Press kit");
    expect(html).toContain(`href="${base}Press"`);
    expect(html).toContain(`href="${base}Design/Combat.md"`);
  });

  it("answers the same 404 for wrong tokens, unknown or expired shares", async () => {
    for (const url of [
      `/cembro/s/press-kit-${OTHER}/`,
      `/cembro/s/nope-${TOKEN}/`,
      `/cembro/s/old-${OTHER}/`,
      `/other/s/press-kit-${TOKEN}/`,
      `/cembro/s/garbage/`
    ]) {
      const res = await get(url);
      expect(res.status, url).toBe(404);
      expect(await res.text()).toContain("no longer shared");
    }
  });

  it("renders a note with only what the share reaches", async () => {
    const res = await get(`${base}Press/Kit.md`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("do not show");
    expect(html).not.toContain("💬");
    expect(html).toContain(`src="${base}Media/logo.png?raw=1"`);
    expect(html).toContain('width="200"');
    expect(html).toContain(`href="${base}Design/Combat.md#rules">the rules</a>`);
    expect(html).toContain(`href="${base}Design/Combat.md" class="internal-link">md link</a>`);
    expect(html).toContain('<span class="dead-link">Secret</span>');
    expect(html).not.toContain("Secret.md");
    expect(html).toContain('class="odd-mark odd-mark-red">hot</mark>');
    expect(html).toContain('<span class="odd-text odd-text-blue">cool</span>');
    expect(html).toContain("<mark>plain</mark>");
    expect(html).toContain('class="callout callout-warning callout-color-green"');
    expect(html).toContain("Careful");
    expect(html).toContain('<input type="checkbox" disabled checked>');
    expect(html).toContain("Inside the embed");
    expect(html).toContain(`src="${base}Media/other.png?raw=1"`);
    // Sidebar tree: several items.
    expect(html).toContain('class="tree"');
  });

  it("serves embedded files' bytes but no page for them", async () => {
    const raw = await get(`${base}Media/logo.png?raw=1`);
    expect(raw.status).toBe(200);
    expect(raw.headers.get("content-type")).toBe("image/png");
    expect(await raw.text()).toBe("PNGDATA-0123456789");
    expect((await get(`${base}Media/logo.png`)).status).toBe(404);
    expect((await get(`${base}Media/private.png?raw=1`)).status).toBe(404);
    expect((await get(`${base}Secret.md?raw=1`)).status).toBe(404);
    expect((await get(`${base}.shares/press-kit.json?raw=1`)).status).toBe(404);
    expect((await get(`${base}Press/.hidden/x.md`)).status).toBe(404);
    expect((await get(`${base}Press/.hidden/x.md?raw=1`)).status).toBe(404);
    expect((await get(`${base}..%2FSecret.md?raw=1`)).status).toBe(404);
    expect((await get(`${base}%2E%2E/Secret.md?raw=1`)).status).not.toBe(200);
  });

  it("supports downloads and ranges", async () => {
    const dl = await get(`${base}Press/Kit.md?raw=1&download=1`);
    expect(dl.headers.get("content-disposition")).toBe("attachment; filename*=UTF-8''Kit.md");
    expect(dl.headers.get("content-security-policy")).toContain("sandbox");
    const part = await get(`${base}Media/logo.png?raw=1`, { Range: "bytes=0-6" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 0-6/18");
    expect(await part.text()).toBe("PNGDATA");
  });

  it("shows shared folders and follows new pushes", async () => {
    const folder = await (await get(`${base}Press`)).text();
    expect(folder).toContain(`href="${base}Press/Kit.md"`);
    expect(folder).not.toContain(".hidden");

    fs.writeFileSync(path.join(work, "Press/New.md"), "fresh");
    git(work, "add", "-A");
    git(work, "commit", "--quiet", "-m", "new");
    git(work, "push", "--quiet", "origin", "main");
    expect((await get(`${base}Press/New.md`)).status).toBe(404);
    await mirror.sync();
    expect((await get(`${base}Press/New.md`)).status).toBe(200);
  }, 30_000);
});
