import { describe, expect, it } from "vitest";
import { formatSize, largeFileProblems, lfsPatternFor } from "../src/large-files";

const MB = 1024 * 1024;

describe("largeFileProblems", () => {
  it("flags files over 50 MB not stored with LFS", () => {
    expect(largeFileProblems([{ path: "a.mov", size: 60 * MB, lfs: false }])).toEqual([
      { path: "a.mov", size: 60 * MB, lfs: false, problem: "not-lfs" }
    ]);
  });

  it("lets LFS files up to 500 MB through, and small files whatever they are", () => {
    expect(
      largeFileProblems([
        { path: "a.mov", size: 400 * MB, lfs: true },
        { path: "b.md", size: 49 * MB, lfs: false },
        { path: "c.png", size: 50 * MB, lfs: false }
      ])
    ).toEqual([]);
  });

  it("flags anything over 500 MB, LFS or not, biggest first", () => {
    const out = largeFileProblems([
      { path: "small.bin", size: 70 * MB, lfs: false },
      { path: "huge.mov", size: 900 * MB, lfs: true },
      { path: "big.zip", size: 600 * MB, lfs: false }
    ]);
    expect(out.map((f) => [f.path, f.problem])).toEqual([
      ["huge.mov", "too-big"],
      ["big.zip", "too-big"],
      ["small.bin", "not-lfs"]
    ]);
  });
});

describe("formatSize / lfsPatternFor", () => {
  it("formats sizes", () => {
    expect(formatSize(52 * MB)).toBe("52 MB");
    expect(formatSize(1.25 * 1024 * MB)).toBe("1.3 GB");
  });

  it("suggests a pattern by extension", () => {
    expect(lfsPatternFor("Art/Final.MOV")).toBe("*.mov");
    expect(lfsPatternFor("Makefile")).toBeNull();
    expect(lfsPatternFor(".env")).toBeNull();
  });
});
