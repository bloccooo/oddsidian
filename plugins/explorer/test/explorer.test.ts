import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type DiskEntry, excluder, isDotPath, parsePatterns, planHide, planReveal } from "../src/hidden/plan";
import { scanHidden } from "../src/hidden/scan";
import {
  fileUrlToPath,
  parseDropFiles,
  parseFileNameW,
  parseNSFilenames,
  parseUriList,
  readClipboardPaths
} from "../src/paste/clipboard";
import { isInside, pastedImageName, uniqueName } from "../src/paste/names";
import { buildIconCss, matchesQuery, normalizeIcon, pushRecent } from "../src/icons/value";

const entry = (p: string, type: "file" | "folder" = "file", mtime = 1): DiskEntry => ({
  path: p,
  type,
  mtime,
  ctime: 1,
  size: 1
});

describe("hidden files: rules", () => {
  it("detects dot paths", () => {
    expect(isDotPath(".gitignore")).toBe(true);
    expect(isDotPath("Art/.cache/x.png")).toBe(true);
    expect(isDotPath("Art/x.png")).toBe(false);
  });

  it("excludes by name, wildcard and path; .git and config dir always", () => {
    const ex = excluder(["*.tmp", ".DS_Store", "Art/.cache"], ".obsidian");
    expect(ex(".git")).toBe(true);
    expect(ex(".git/HEAD")).toBe(true);
    expect(ex(".obsidian/app.json")).toBe(true);
    expect(ex("Docs/.DS_Store")).toBe(true);
    expect(ex(".x.tmp")).toBe(true);
    expect(ex("Art/.cache/a")).toBe(true);
    expect(ex(".gitignore")).toBe(false);
    expect(ex(".comments/c1.json")).toBe(false);
    expect(ex(".gitattributes")).toBe(false);
  });

  it("parses patterns", () => {
    expect(parsePatterns(" .a \n\n.b, .a")).toEqual([".a", ".b"]);
  });
});

describe("hidden files: plan", () => {
  const vault = (files: Record<string, { type: "file" | "folder"; mtime: number }>) => ({
    get: (p: string) => (files[p] ? { ...files[p]!, size: 1 } : null)
  });

  it("adds parents first, removes children first, updates modified files", () => {
    const found = [entry(".comments/a.json"), entry(".comments", "folder"), entry(".gitignore", "file", 5)];
    const plan = planReveal(found, new Set([".old", ".olddir/x", ".olddir"]), {
      get: (p) =>
        ({
          ".gitignore": { type: "file" as const, mtime: 1, size: 1 },
          ".old": { type: "file" as const, mtime: 1, size: 1 },
          ".olddir": { type: "folder" as const, mtime: 0, size: 0 },
          ".olddir/x": { type: "file" as const, mtime: 1, size: 1 }
        })[p] ?? null
    });
    expect(plan.add.map((e) => e.path)).toEqual([".comments", ".comments/a.json"]);
    expect(plan.modify.map((e) => e.path)).toEqual([".gitignore"]);
    expect(plan.remove.map((e) => e.path)).toEqual([".olddir/x", ".old", ".olddir"]);
    expect([...plan.revealed].sort()).toEqual([".comments", ".comments/a.json", ".gitignore"]);
  });

  it("hides only what's still in the vault, children first", () => {
    const v = vault({ ".c": { type: "folder", mtime: 0 }, ".c/x": { type: "file", mtime: 1 } });
    expect(planHide(new Set([".c", ".c/x", ".gone"]), v).map((r) => r.path)).toEqual([".c/x", ".c"]);
  });
});

describe("hidden files: scan", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odd-explorer-"));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("finds dot entries in known folders and everything inside dot folders", async () => {
    fs.mkdirSync(path.join(dir, ".git/objects"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".git/HEAD"), "ref");
    fs.mkdirSync(path.join(dir, ".comments/archive"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".comments/archive/a.json"), "{}");
    fs.writeFileSync(path.join(dir, ".gitignore"), "x");
    fs.mkdirSync(path.join(dir, "Art"));
    fs.writeFileSync(path.join(dir, "Art/.DS_Store"), "");
    fs.writeFileSync(path.join(dir, "Art/.notes"), "n");
    fs.writeFileSync(path.join(dir, "Art/visible.png"), "");
    const { entries, truncated } = await scanHidden(fs, path, dir, ["", "Art"], excluder([".DS_Store"], ".obsidian"));
    expect(truncated).toBe(false);
    expect(entries.map((e) => `${e.type}:${e.path}`).sort()).toEqual([
      "file:.comments/archive/a.json",
      "file:.gitignore",
      "file:Art/.notes",
      "folder:.comments",
      "folder:.comments/archive"
    ]);
  });
});

describe("paste: clipboard formats", () => {
  it("converts file URLs", () => {
    expect(fileUrlToPath("file:///Users/me/My%20Art.png", false)).toBe("/Users/me/My Art.png");
    expect(fileUrlToPath("file:///C:/Users/me/a.png", true)).toBe("C:\\Users\\me\\a.png");
    expect(fileUrlToPath("file://server/share/a.png", true)).toBe("\\\\server\\share\\a.png");
    expect(fileUrlToPath("https://x", false)).toBeNull();
  });

  it("parses GNOME / uri-list", () => {
    expect(parseUriList("copy\nfile:///home/a.png\r\nfile:///home/b%23.png\n")).toEqual([
      "/home/a.png",
      "/home/b#.png"
    ]);
  });

  it("parses macOS NSFilenamesPboardType", () => {
    const plist = `<?xml version="1.0"?><plist version="1.0"><array>
      <string>/Users/me/a &amp; b.png</string><string>/Users/me/Folder</string></array></plist>`;
    expect(parseNSFilenames(plist)).toEqual(["/Users/me/a & b.png", "/Users/me/Folder"]);
  });

  it("parses Windows FileNameW and CF_HDROP", () => {
    const utf16 = (s: string) => new Uint8Array(Buffer.from(s, "utf16le"));
    expect(parseFileNameW(utf16("C:\\a.png\0junk"))).toEqual(["C:\\a.png"]);
    const list = utf16("C:\\a.png\0C:\\Dir\0\0");
    const header = new Uint8Array(20);
    new DataView(header.buffer).setUint32(0, 20, true);
    new DataView(header.buffer).setUint32(16, 1, true);
    const buf = new Uint8Array(20 + list.length);
    buf.set(header);
    buf.set(list, 20);
    expect(parseDropFiles(buf)).toEqual(["C:\\a.png", "C:\\Dir"]);
    expect(parseDropFiles(new Uint8Array(3))).toEqual([]);
  });

  it("reads per platform and survives a broken clipboard", () => {
    const clip = (data: Record<string, string>) => ({
      availableFormats: () => Object.keys(data),
      read: (f: string) => data[f] ?? "",
      readBuffer: () => {
        throw new Error("nope");
      }
    });
    expect(readClipboardPaths(clip({ "public.file-url": "file:///Users/a.png" }), "darwin")).toEqual(["/Users/a.png"]);
    expect(readClipboardPaths(clip({ "text/plain": "hello" }), "darwin")).toEqual([]);
    expect(readClipboardPaths(clip({}), "win32")).toEqual([]);
    expect(readClipboardPaths(clip({ "text/uri-list": "file:///x" }), "linux")).toEqual(["/x"]);
  });
});

describe("paste: names", () => {
  it("finds a free name", () => {
    const taken = new Set(["a.png", "a 2.png", "Dir", ".env"]);
    expect(uniqueName("a.png", (n) => taken.has(n))).toBe("a 3.png");
    expect(uniqueName("Dir", (n) => taken.has(n))).toBe("Dir 2");
    expect(uniqueName(".env", (n) => taken.has(n))).toBe(".env 2");
    expect(uniqueName("new.png", (n) => taken.has(n))).toBe("new.png");
  });

  it("detects copying a folder into itself", () => {
    expect(isInside("/v/Art/Sub", "/v/Art")).toBe(true);
    expect(isInside("/v/Art", "/v/Art/")).toBe(true);
    expect(isInside("/v/Artwork", "/v/Art")).toBe(false);
  });

  it("names pasted pictures", () => {
    expect(pastedImageName(new Date(2026, 10, 29, 14, 3, 5))).toBe("Pasted image 20261129-140305.png");
  });
});

describe("page icons", () => {
  it("accepts emoji only", () => {
    expect(normalizeIcon(" 🎨 ")).toBe("🎨");
    expect(normalizeIcon("🇮🇹")).toBe("🇮🇹");
    expect(normalizeIcon("👩‍💻")).toBe("👩‍💻");
    expect(normalizeIcon("star")).toBeNull();
    expect(normalizeIcon(3)).toBeNull();
    expect(normalizeIcon("🎨 🎨")).toBeNull();
  });

  it("builds explorer CSS with escaped paths", () => {
    expect(buildIconCss(new Map([['Lore/"Big" one.md', "🐉"]]))).toBe(
      '.nav-file-title[data-path="Lore/\\"Big\\" one.md"] .nav-file-title-content::before { content: "🐉"; }'
    );
  });

  it("searches by word starts", () => {
    expect(matchesQuery("crossed swords", "sw")).toBe(true);
    expect(matchesQuery("crossed swords", "cro sw")).toBe(true);
    expect(matchesQuery("crossed swords", "words")).toBe(false);
    expect(matchesQuery("fire", "")).toBe(true);
  });

  it("keeps recent emoji unique and capped", () => {
    expect(pushRecent(["a", "b", "c"], "b", 3)).toEqual(["b", "a", "c"]);
    expect(pushRecent(["a", "b", "c"], "d", 3)).toEqual(["d", "a", "b"]);
  });
});
