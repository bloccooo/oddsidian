import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  DEFAULT_HIDDEN_PATTERNS,
  biggestHiddenFolder,
  type DiskEntry,
  excluder,
  isDotPath,
  parsePatterns,
  planHide,
  planReveal,
  revealedWithin
} from "../src/hidden/plan";
import { scanHidden } from "../src/hidden/scan";
import { rowAction } from "../src/keys/keys";
import {
  clipboardFiles,
  fileNameW,
  fileUrlToPath,
  nsFilenamesPlist,
  pathToFileUrl,
  parseDropFiles,
  parseFileNameW,
  parseNSFilenames,
  parseUriList,
  readClipboardPaths
} from "../src/paste/clipboard";
import { doubleClickOpensDefaultApp, looksLikeText } from "../src/open/rules";
import { isInside, pastedImageName, uniqueName } from "../src/paste/names";
import { normalizeExtension, safeBaseName, uniqueFilePath } from "../src/create/names";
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

  it("excludes by name, wildcard and path", () => {
    const ex = excluder(["*.tmp", ".DS_Store", "Art/.cache", ".git/objects"]);
    expect(ex(".git")).toBe(false);
    expect(ex(".git/HEAD")).toBe(false);
    expect(ex(".git/objects/ab/cdef")).toBe(true);
    expect(ex(".obsidian/app.json")).toBe(false);
    expect(ex("Docs/.DS_Store")).toBe(true);
    expect(ex(".x.tmp")).toBe(true);
    expect(ex("Art/.cache/a")).toBe(true);
    expect(ex(".gitignore")).toBe(false);
  });

  it("default list shows .git and .obsidian but not their heavy parts", () => {
    const ex = excluder(DEFAULT_HIDDEN_PATTERNS);
    expect(ex(".git/config")).toBe(false);
    expect(ex(".obsidian/app.json")).toBe(false);
    expect(ex(".git/lfs/objects/x")).toBe(true);
    expect(ex(".obsidian/workspace.json")).toBe(true);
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

describe("hidden files: deleted", () => {
  it("drops the deleted path and everything inside it, nothing else", () => {
    const revealed = new Set([".c", ".c/x", ".c/y/z", ".cc", "A/.c"]);
    expect([...revealedWithin(revealed, ".c")]).toEqual([".c", ".c/x", ".c/y/z"]);
    expect([...revealedWithin(revealed, ".c/x")]).toEqual([".c/x"]);
    expect([...revealedWithin(revealed, "nope")]).toEqual([]);
  });
});

describe("hidden files: biggest folder", () => {
  const entry = (p: string): DiskEntry => ({ path: p, type: "file", mtime: 0, ctime: 0, size: 0 });
  it("names the hidden folder with the most files inside", () => {
    const entries = ["Art/.cache/a", "Art/.cache/b/c", "Art/.cache/d", ".venv/x", ".venv/y", ".gitignore"].map(entry);
    expect(biggestHiddenFolder(entries)).toBe("Art/.cache");
  });
  it("gives null when no folder holds several files", () => {
    expect(biggestHiddenFolder([".gitignore", ".a/b"].map(entry))).toBeNull();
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
    const { entries, truncated } = await scanHidden(fs, path, dir, ["", "Art"], excluder([".DS_Store", ".git"]));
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

describe("click to open", () => {
  it("double-click opens media and unknown files, not notes or code", () => {
    expect(doubleClickOpensDefaultApp("png", "image")).toBe(true);
    expect(doubleClickOpensDefaultApp("mp4", "video")).toBe(true);
    expect(doubleClickOpensDefaultApp("xlsx", "odd-xlsx")).toBe(true);
    expect(doubleClickOpensDefaultApp("psd", null)).toBe(true);
    expect(doubleClickOpensDefaultApp("md", "markdown")).toBe(false);
    expect(doubleClickOpensDefaultApp("canvas", "canvas")).toBe(false);
    expect(doubleClickOpensDefaultApp("ts", "odd-code")).toBe(false);
    expect(doubleClickOpensDefaultApp("csv", "odd-xlsx")).toBe(false);
    expect(doubleClickOpensDefaultApp("html", "odd-html")).toBe(false);
  });

  it("sniffs text", () => {
    expect(looksLikeText(new TextEncoder().encode("*.png filter=lfs\n"))).toBe(true);
    expect(looksLikeText(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1]))).toBe(false);
    expect(looksLikeText(new Uint8Array())).toBe(true);
  });
});

describe("new files: names", () => {
  it("normalizes extensions", () => {
    expect(normalizeExtension(" .PY ")).toBe("py");
    expect(normalizeExtension("tscn")).toBe("tscn");
    expect(normalizeExtension("")).toBeNull();
    expect(normalizeExtension("a b")).toBeNull();
    expect(normalizeExtension("tar.gz")).toBeNull();
  });

  it("cleans base names", () => {
    expect(safeBaseName("  My: file? ")).toBe("My file");
    expect(safeBaseName("...")).toBe("Untitled");
    expect(safeBaseName("")).toBe("Untitled");
  });

  it("finds a free path", () => {
    const taken = new Set(["Art/Untitled.canvas", "Art/Untitled 2.canvas"]);
    expect(uniqueFilePath("Art", "Untitled", "canvas", (p) => taken.has(p))).toBe("Art/Untitled 3.canvas");
    expect(uniqueFilePath("", "notes", "txt", () => false)).toBe("notes.txt");
  });
});

describe("clicked row keys", () => {
  const k = (key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "shiftKey" | "altKey", boolean>> = {}) =>
    rowAction({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });
  it("Enter renames, ⌘⌫ / Ctrl+Backspace / Delete delete", () => {
    expect(k("Enter")).toBe("rename");
    expect(k("Backspace", { metaKey: true })).toBe("delete");
    expect(k("Backspace", { ctrlKey: true })).toBe("delete");
    expect(k("Delete")).toBe("delete");
  });
  it("⌘ / Ctrl + D duplicates, + C copies, + V pastes", () => {
    expect(k("d", { metaKey: true })).toBe("duplicate");
    expect(k("D", { ctrlKey: true })).toBe("duplicate");
    expect(k("c", { metaKey: true })).toBe("copy");
    expect(k("v", { ctrlKey: true })).toBe("paste");
  });
  it("leaves other keys alone", () => {
    expect(k("d")).toBeNull();
    expect(k("c")).toBeNull();
    expect(k("c", { metaKey: true, shiftKey: true })).toBeNull();
    expect(k("Backspace")).toBeNull();
    expect(k("Enter", { metaKey: true })).toBeNull();
    expect(k("Backspace", { metaKey: true, shiftKey: true })).toBeNull();
    expect(k("a")).toBeNull();
  });
});

describe("copying files to the clipboard", () => {
  const fake = (format: string, data: Uint8Array) => ({
    availableFormats: () => [format],
    read: (f: string) => (f === format ? new TextDecoder().decode(data) : ""),
    readBuffer: (f: string) => (f === format ? data : new Uint8Array())
  });
  const roundTrip = (paths: string[], platform: string) => {
    const files = clipboardFiles(paths, platform)!;
    return readClipboardPaths(fake(files.format, files.data), platform);
  };

  it("macOS: reads back what it writes, odd names included", () => {
    const paths = ["/Users/me/a & b <1>.md", "/Users/me/Art"];
    expect(roundTrip(paths, "darwin")).toEqual(paths);
    expect(nsFilenamesPlist(["/x"])).toContain("<string>/x</string>");
  });
  it("Linux: reads back what it writes", () => {
    const paths = ["/home/me/a b#1.md", "/home/me/été"];
    expect(roundTrip(paths, "linux")).toEqual(paths);
  });
  it("Windows: one path as FileNameW, more can't be held", () => {
    expect(roundTrip(["C:\\Vault\\Note é.md"], "win32")).toEqual(["C:\\Vault\\Note é.md"]);
    expect(fileNameW("a")).toEqual(new Uint8Array([97, 0, 0, 0]));
    expect(clipboardFiles(["C:\\a", "C:\\b"], "win32")).toBeNull();
    expect(clipboardFiles([], "darwin")).toBeNull();
  });
  it("file URLs round-trip", () => {
    for (const [p, win] of [
      ["/a b/c%d.md", false],
      ["C:\\x y\\z.md", true],
      ["\\\\server\\share\\a b", true]
    ] as const) {
      expect(fileUrlToPath(pathToFileUrl(p, win), win)).toBe(p);
    }
  });
});
