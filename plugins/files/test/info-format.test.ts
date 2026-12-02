import { describe, expect, it } from "vitest";
import { countWords, fileKind, formatBytes, formatDuration, isDocument, kindLabel } from "../src/info/format";

describe("format", () => {
  it("formats sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 1024)).toBe("1 MB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
    expect(formatBytes(-1)).toBe("–");
  });

  it("formats durations", () => {
    expect(formatDuration(75.4)).toBe("1:15");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(Number.NaN)).toBe("–");
  });

  it("classifies files", () => {
    expect(fileKind("PNG")).toBe("image");
    expect(fileKind("mov")).toBe("video");
    expect(fileKind("psd")).toBe("other");
    expect(isDocument("md")).toBe(true);
    expect(isDocument("canvas")).toBe(true);
    expect(isDocument("png")).toBe(false);
    expect(kindLabel("image", "png")).toBe("PNG image");
    expect(kindLabel("other", "")).toBe("File");
    expect(kindLabel("other", "psd")).toBe("PSD file");
  });

  it("counts words, ignoring frontmatter", () => {
    expect(countWords("---\ntags: [a, b]\n---\nHello world, it's 2026!")).toBe(4);
    expect(countWords("")).toBe(0);
  });
});
