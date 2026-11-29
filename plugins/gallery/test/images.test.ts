import { describe, expect, it } from "vitest";
import {
  candidatePaths,
  cleanLink,
  extensionOf,
  isImagePath,
  looksLikeImageFolder,
  naturalCompare,
  parseGalleryBlock
} from "../src/images";

describe("images", () => {
  it("detects image files", () => {
    expect(isImagePath("Art/a.PNG")).toBe(true);
    expect(isImagePath("Art/a.psd")).toBe(false);
    expect(extensionOf(".gitignore")).toBe("");
    expect(extensionOf("a.b/c")).toBe("");
  });

  it("sorts naturally", () => {
    expect(["img10.png", "img2.png", "Img1.png"].sort(naturalCompare)).toEqual(["Img1.png", "img2.png", "img10.png"]);
  });

  it("recognises image folders", () => {
    expect(looksLikeImageFolder(["a.png", "b.jpg", "c.webp", "Sub"])).toBe(true);
    expect(looksLikeImageFolder(["a.png", "b.jpg"])).toBe(false);
    expect(looksLikeImageFolder(["a.png", "b.jpg", "c.png", "1.md", "2.md", "3.md"])).toBe(false);
  });
});

describe("gallery block", () => {
  it("parses sources and options", () => {
    expect(parseGalleryBlock("Art/Concepts\n\n[[Art/Logo.png|logo]]\nsize: 120\nsubfolders: yes\n// note")).toEqual({
      sources: ["Art/Concepts", "Art/Logo.png"],
      size: 120,
      recursive: true
    });
    expect(parseGalleryBlock("size: 5").size).toBeNull();
  });

  it("cleans links", () => {
    expect(cleanLink("/Art/Concepts/")).toBe("Art/Concepts");
    expect(cleanLink("![[a.png]]")).toBe("a.png");
  });

  it("tries paths as written, then relative to the note", () => {
    expect(candidatePaths("Concepts", "Art")).toEqual(["Concepts", "Art/Concepts"]);
    expect(candidatePaths(".", "Art")).toEqual(["Art"]);
    expect(candidatePaths("x", "/")).toEqual(["x"]);
  });
});
