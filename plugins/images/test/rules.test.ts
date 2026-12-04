import { describe, expect, it } from "vitest";
import {
  byHandSummary,
  gifFrames,
  isAnimated,
  isCandidate,
  isRawName,
  pastedName,
  targetSize,
  webpPath
} from "../src/convert/rules";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const u32be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u32le = (n: number) => u32be(n).reverse();

describe("which files", () => {
  it("converts common bitmaps, never SVG / AVIF / raw", () => {
    expect(isCandidate("Art/a.PNG")).toBe(true);
    expect(isCandidate("a.jpeg")).toBe(true);
    expect(isCandidate("a.webp")).toBe(true);
    expect(isCandidate("a.svg")).toBe(false);
    expect(isCandidate("a.avif")).toBe(false);
    expect(isCandidate("a.psd")).toBe(false);
    expect(isCandidate("Art/photo.raw.jpg")).toBe(false);
    expect(isCandidate("Art/sheet.RAW.png")).toBe(false);
  });

  it("recognises raw names only at the end", () => {
    expect(isRawName("raw.png")).toBe(false);
    expect(isRawName("a.raw.png")).toBe(true);
    expect(isRawName("a.raw/b.png")).toBe(false);
  });
});

describe("targetSize", () => {
  it("never enlarges", () => expect(targetSize(800, 600, 2560)).toEqual({ width: 800, height: 600 }));
  it("fits the long side", () => expect(targetSize(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 }));
  it("works for portrait", () => expect(targetSize(1000, 5000, 2500)).toEqual({ width: 500, height: 2500 }));
});

describe("webpPath", () => {
  it("swaps the extension", () => expect(webpPath("Art/a b.png", () => false)).toBe("Art/a b.webp"));
  it("avoids existing files", () => {
    const taken = new Set(["a.webp", "a 1.webp"]);
    expect(webpPath("a.png", (p) => taken.has(p))).toBe("a 2.webp");
  });
});

describe("pastedName", () => {
  it("matches Obsidian's format", () =>
    expect(pastedName(new Date(2026, 10, 29, 9, 5, 3))).toBe("Pasted image 20261129090503"));
});

describe("isAnimated", () => {
  const gifHeader = bytes("GIF89a", [1, 0, 1, 0, 0, 0, 0]); // 1x1, no colour table
  const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0x44, 0];
  const gce = [0x21, 0xf9, 4, 0, 0, 0, 0, 0];

  it("counts GIF frames", () => {
    expect(gifFrames(bytes([...gifHeader], frame, [0x3b]))).toBe(1);
    expect(gifFrames(bytes([...gifHeader], gce, frame, gce, frame, [0x3b]))).toBe(2);
    expect(isAnimated(bytes([...gifHeader], gce, frame, [0x3b]))).toBe(false);
    expect(isAnimated(bytes([...gifHeader], frame, frame, [0x3b]))).toBe(true);
  });

  it("treats a broken GIF as animated (leave it alone)", () => {
    expect(isAnimated(bytes([...gifHeader], [0x99]))).toBe(true);
  });

  const png = (chunks: string[]) =>
    bytes([0x89], "PNG\r\n\x1a\n", ...chunks.flatMap((t) => [u32be(0), t, [0, 0, 0, 0]]));
  it("detects APNG", () => {
    expect(isAnimated(png(["IHDR", "IDAT", "IEND"]))).toBe(false);
    expect(isAnimated(png(["IHDR", "acTL", "IDAT", "IEND"]))).toBe(true);
  });

  const webp = (...chunks: (number[] | string)[]) => bytes("RIFF", u32le(0), "WEBP", ...chunks);
  it("detects animated WebP", () => {
    expect(isAnimated(webp("VP8 ", u32le(2), [0, 0]))).toBe(false);
    expect(isAnimated(webp("VP8X", u32le(10), [0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
    expect(isAnimated(webp("VP8X", u32le(10), [0x12, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
  });

  it("leaves JPEGs alone", () => expect(isAnimated(bytes([0xff, 0xd8, 0xff, 0xe0])).valueOf()).toBe(false));
});

describe("Make pictures smaller: summary", () => {
  const none = { converted: 0, saved: 0, animated: 0, unreadable: 0, noEncoder: 0, failed: 0 };
  it("says what was saved, and what was left and why", () => {
    expect(byHandSummary({ ...none, converted: 2, saved: 2048, animated: 1 })).toMatch(
      /^Made 2 pictures smaller \(.+ saved\)\. 1 animated left as they are\.$/
    );
    expect(byHandSummary(none)).toBe("Nothing to make smaller: the pictures are already small.");
  });
  it("doesn't call unreadable pictures already small", () => {
    expect(byHandSummary({ ...none, unreadable: 3 })).toBe(
      "No picture was made smaller. 3 pictures couldn't be read (not downloaded yet, or damaged): sync again, then try once more."
    );
    expect(byHandSummary({ ...none, noEncoder: 4 })).toBe("This device can't make WebP pictures: nothing was changed.");
  });
});
