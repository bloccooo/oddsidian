import { describe, expect, it } from "vitest";
import { resolveLink, splitLinkTarget } from "./links";
import { normalizeRelayUrl, relayProblem } from "./relay";
import {
  type Share,
  addPath,
  coveringPath,
  isHiddenPath,
  isShareExpired,
  listedFiles,
  newShareSlug,
  newShareToken,
  parseShare,
  parseSharePath,
  parseShareLinkId,
  reachableFiles,
  renameInPaths,
  serializeShare,
  shareLinkId,
  shareUrl
} from "./shares";

const share = (paths: string[], extra: Partial<Share> = {}): Share => ({
  slug: "press-kit",
  name: "Press kit",
  token: "x7f2k5q4m7c3h6wz",
  access: "link",
  paths,
  expires: null,
  createdBy: "ada-k3f9",
  createdAt: "2026-11-30T10:00:00Z",
  ...extra
});

describe("share files", () => {
  it("round-trips and keeps the slug out of the file", () => {
    const s = share(["Press", "Design/Combat.md"], { expires: "2027-01-15" });
    const text = serializeShare(s);
    expect(JSON.parse(text)).not.toHaveProperty("slug");
    expect(parseShare(text, "press-kit")).toEqual(s);
  });

  it("drops an empty expiry and rejects broken files", () => {
    expect(JSON.parse(serializeShare(share([])))).not.toHaveProperty("expires");
    expect(parseShare("nope", "a")).toBeNull();
    expect(parseShare(JSON.stringify({ token: "short" }), "a")).toBeNull();
    expect(parseShare(JSON.stringify({ token: "x7f2k5q4m7c3h6wz" }), "Bad Slug")).toBeNull();
  });

  it("cleans paths: no hidden paths, no duplicates, no slashes around", () => {
    const text = JSON.stringify({ token: "x7f2k5q4m7c3h6wz", paths: ["/A/", "A", ".obsidian", "B/.git/x", 3, ""] });
    expect(parseShare(text, "s")!.paths).toEqual(["A"]);
  });

  it("maps file paths to slugs", () => {
    expect(parseSharePath(".shares/press-kit.json")).toBe("press-kit");
    expect(parseSharePath(".shares/Press kit.json")).toBeNull();
    expect(parseSharePath("shares/press-kit.json")).toBeNull();
  });
});

describe("slugs, tokens, links", () => {
  it("makes readable unique slugs", () => {
    const taken = new Set(["press-kit"]);
    expect(newShareSlug("Press kit", (s) => taken.has(s))).toBe("press-kit-2");
    expect(newShareSlug("Éléments ✨", () => false)).toBe("elements");
    expect(newShareSlug("!!!", () => false)).toBe("share");
  });

  it("makes 16-char base32 tokens", () => {
    const t = newShareToken();
    expect(t).toMatch(/^[a-z2-7]{16}$/);
    expect(newShareToken()).not.toBe(t);
    expect(newShareToken((n) => new Uint8Array(n).fill(255))).toBe("7777777777777777");
  });

  it("builds and parses link ids", () => {
    const s = share([]);
    expect(shareLinkId(s)).toBe("press-kit-x7f2k5q4m7c3h6wz");
    expect(parseShareLinkId("press-kit-x7f2k5q4m7c3h6wz")).toEqual({ slug: "press-kit", token: "x7f2k5q4m7c3h6wz" });
    expect(parseShareLinkId("x7f2k5q4m7c3h6wz")).toBeNull();
    expect(parseShareLinkId("press-kit_x7f2k5q4m7c3h6wz")).toBeNull();
    expect(shareUrl("https://r.x/", "cembro", s)).toBe("https://r.x/cembro/s/press-kit-x7f2k5q4m7c3h6wz/");
  });

  it("expires after the last day", () => {
    expect(isShareExpired(share([], { expires: "2027-01-15" }), "2027-01-15")).toBe(false);
    expect(isShareExpired(share([], { expires: "2027-01-15" }), "2027-01-16")).toBe(true);
    expect(isShareExpired(share([]), "2099-01-01")).toBe(false);
  });
});

describe("paths", () => {
  it("knows hidden paths", () => {
    expect(isHiddenPath(".comments/x.json")).toBe(true);
    expect(isHiddenPath("A/.git")).toBe(true);
    expect(isHiddenPath("A/b.md")).toBe(false);
  });

  it("finds what covers a path, never hidden ones", () => {
    const s = share(["Press", "Design/Combat.md"]);
    expect(coveringPath(s, "Press/logo.png")).toBe("Press");
    expect(coveringPath(s, "Pressure.md")).toBeNull();
    expect(coveringPath(s, "Design/Combat.md")).toBe("Design/Combat.md");
    expect(coveringPath(s, "Press/.hidden/x.png")).toBeNull();
  });

  it("follows renames of files and folders", () => {
    expect(renameInPaths(["Press", "Design/Combat.md"], "Design", "GDD")).toEqual(["Press", "GDD/Combat.md"]);
    expect(renameInPaths(["Press"], "Press/logo.png", "Press/logo2.png")).toBeNull();
    expect(renameInPaths(["Press/a.md", "Press"], "Press/a.md", "Press/b.md")).toEqual(["Press/b.md", "Press"]);
  });

  it("adds paths without redundancy", () => {
    expect(addPath(["Press/a.md", "Other.md"], "Press")).toEqual(["Other.md", "Press"]);
    expect(addPath(["Press"], "Press/a.md")).toEqual(["Press"]);
    expect(addPath([], "/")).toEqual([]);
  });

  it("lists and reaches embedded files", () => {
    const files = new Set(["Press/kit.md", "Press/.x/y.md", "Media/logo.png", "Media/secret.png", "Notes/inner.md"]);
    const listed = listedFiles(share(["Press"]), files);
    expect([...listed]).toEqual(["Press/kit.md"]);
    const embeds: Record<string, string[]> = {
      "Press/kit.md": ["logo.png", "inner"],
      "Notes/inner.md": ["../Media/logo.png"]
    };
    const reach = reachableFiles(listed, files, (p) => embeds[p] ?? []);
    expect([...reach].sort()).toEqual(["Media/logo.png", "Notes/inner.md", "Press/kit.md"]);
  });
});

describe("links", () => {
  const files = ["Design/Combat.md", "Design/img/a.png", "Lore/Combat.md", "Media/My pic.png", "Top.md"];

  it("splits targets", () => {
    expect(splitLinkTarget("Note#Head|shown")).toEqual({ path: "Note", subpath: "#Head", alias: "shown" });
  });

  it("resolves like Obsidian", () => {
    expect(resolveLink("Top", "Design/Combat.md", files)).toBe("Top.md");
    expect(resolveLink("Combat", "Lore/x.md", files)).toBe("Lore/Combat.md"); // same folder first
    expect(resolveLink("Combat#Rules", "Top.md", files)).toBe("Lore/Combat.md"); // shortest path
    expect(resolveLink("img/a.png", "Design/Combat.md", files)).toBe("Design/img/a.png");
    expect(resolveLink("My%20pic.png", "Top.md", files)).toBe("Media/My pic.png");
    expect(resolveLink("my pic.PNG", "Top.md", files)).toBe("Media/My pic.png");
    expect(resolveLink("../Top.md", "Design/Combat.md", files)).toBe("Top.md");
    expect(resolveLink("https://x.com/a.png", "Top.md", files)).toBeNull();
    expect(resolveLink("Missing", "Top.md", files)).toBeNull();
    expect(resolveLink("../../x", "Top.md", files)).toBeNull();
  });
});

describe("relay settings", () => {
  it("normalises and checks", () => {
    expect(normalizeRelayUrl(" https://r.x// ")).toBe("https://r.x");
    expect(relayProblem({ url: "https://r.x", vault: "cembro", token: "t" })).toBeNull();
    expect(relayProblem({ url: "r.x", vault: "cembro", token: "t" })).toMatch(/URL/);
    expect(relayProblem({ url: "http://r.x", vault: "cembro", token: "t" })).toMatch(/https/);
    expect(relayProblem({ url: "http://localhost:8787", vault: "cembro", token: "t" })).toBeNull();
    expect(relayProblem({ url: "http://127.0.0.1:8787/", vault: "cembro", token: "t" })).toBeNull();
    expect(relayProblem({ url: "http://localhost.evil.com", vault: "cembro", token: "t" })).toMatch(/https/);
    expect(relayProblem({ url: "https://r.x", vault: "api", token: "t" })).toMatch(/vault/);
    expect(relayProblem({ url: "https://r.x", vault: "cembro", token: " " })).toMatch(/token/);
  });
});
