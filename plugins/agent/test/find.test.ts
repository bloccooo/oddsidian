import { describe, expect, it } from "vitest";
import { atLeast, augmentedPath, candidates, loggedOut, MIN_VERSION, parseVersion } from "../src/claude/find";

describe("versions", () => {
  it("parses claude --version", () => {
    expect(parseVersion("2.1.334 (Claude Code)\n")).toEqual([2, 1, 334]);
    expect(parseVersion("command not found")).toBeNull();
  });
  it("compares", () => {
    expect(atLeast([2, 1, 334], MIN_VERSION)).toBe(true);
    expect(atLeast([2, 1, 326], "2.1.326")).toBe(true);
    expect(atLeast([2, 1, 99], "2.1.326")).toBe(false);
    expect(atLeast([3, 0, 0], "2.1.326")).toBe(true);
    expect(atLeast([1, 9, 999], "2.1.326")).toBe(false);
  });
});

describe("paths", () => {
  it("adds the usual install places once", () => {
    const p = augmentedPath("/usr/bin:/opt/homebrew/bin", "darwin", "/Users/me").split(":");
    expect(p.slice(0, 2)).toEqual(["/usr/bin", "/opt/homebrew/bin"]);
    expect(p).toContain("/Users/me/.local/bin");
    expect(p.filter((d) => d === "/usr/bin")).toHaveLength(1);
  });
  it("lists candidates per PATH entry", () => {
    expect(candidates("/a:/b", "darwin")).toEqual(["/a/claude", "/b/claude"]);
  });
});

describe("loggedOut", () => {
  it("only trusts a clear answer", () => {
    expect(loggedOut(1, '{"loggedIn": false}')).toBe(true);
    expect(loggedOut(1, "Not logged in. Run /login")).toBe(true);
    expect(loggedOut(0, '{"loggedIn": true}')).toBe(false);
    expect(loggedOut(1, "error: unknown command 'auth'")).toBe(false);
  });
});
