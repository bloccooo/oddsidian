import { describe, expect, it } from "vitest";
import {
  assetSummary,
  countWords,
  fileKind,
  formatBytes,
  formatDuration,
  isAsset,
  kindLabel
} from "../src/info/format";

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
    expect(fileKind("GLB")).toBe("model");
    expect(kindLabel("model", "fbx")).toBe("FBX 3D model");
    expect(kindLabel("image", "png")).toBe("PNG image");
    expect(kindLabel("other", "")).toBe("File");
    expect(kindLabel("other", "psd")).toBe("PSD file");
  });

  it("counts words, ignoring frontmatter", () => {
    expect(countWords("---\ntags: [a, b]\n---\nHello world, it's 2026!")).toBe(4);
    expect(countWords("")).toBe(0);
  });
});

describe("assets", () => {
  it("are pictures, video, audio and 3D models only", () => {
    for (const e of ["png", "svg", "mp4", "mp3", "glb", "obj"]) expect(isAsset(e)).toBe(true);
    for (const e of ["md", "canvas", "base", "pdf", "xlsx", "csv", "table", "ts", "html", "psd"]) {
      expect(isAsset(e)).toBe(false);
    }
  });
  it("sums up what's known, size last", () => {
    expect(assetSummary({}, 2048)).toBe("2 KB");
    expect(assetSummary({ width: 1920, height: 1080 }, 2048)).toBe("1920 × 1080 px · 2 KB");
    expect(assetSummary({ width: 640, height: 360, duration: 75 }, 2048)).toBe("640 × 360 px · 1:15 · 2 KB");
    expect(assetSummary({ duration: 192 }, 2048)).toBe("3:12 · 2 KB");
  });
});
