import { describe, expect, it } from "vitest";
import { availablePath, mediaFolderName, nearestMediaFolder, splitName } from "../src/attachments/folder";

describe("mediaFolderName", () => {
  it("accepts a single folder at the vault root", () => {
    expect(mediaFolderName("Media")).toBe("Media");
    expect(mediaFolderName("/Media/")).toBe("Media");
  });

  it("leaves other settings to Obsidian", () => {
    for (const s of [undefined, "", "/", "./", "./assets", "Files/Media", "."]) expect(mediaFolderName(s)).toBeNull();
  });
});

describe("nearestMediaFolder", () => {
  const folders = new Set(["Media", "Production/Media", "Production/Shoot/Day 1", "Theory"]);
  const isFolder = (p: string) => folders.has(p);

  it("finds the closest one climbing up", () => {
    expect(nearestMediaFolder("Production/Shoot/Day 1/Note.md", "Media", isFolder)).toBe("Production/Media");
    expect(nearestMediaFolder("Production/Note.md", "Media", isFolder)).toBe("Production/Media");
  });

  it("prefers the note's own folder", () => {
    folders.add("Production/Shoot/Media");
    expect(nearestMediaFolder("Production/Shoot/Note.md", "Media", isFolder)).toBe("Production/Shoot/Media");
  });

  it("returns null when only the root one would do", () => {
    expect(nearestMediaFolder("Theory/Note.md", "Media", isFolder)).toBeNull();
    expect(nearestMediaFolder("Note.md", "Media", isFolder)).toBeNull();
  });
});

describe("availablePath", () => {
  it("numbers like Obsidian when the name is taken", () => {
    const taken = new Set(["A/Media/photo.png", "A/Media/photo 1.png"]);
    expect(availablePath("A/Media", "photo.png", (p) => taken.has(p))).toBe("A/Media/photo 2.png");
    expect(availablePath("A/Media", "other.png", (p) => taken.has(p))).toBe("A/Media/other.png");
  });

  it("splits only the last extension", () => {
    expect(splitName("photo.raw.jpg")).toEqual(["photo.raw", "jpg"]);
    expect(splitName("README")).toEqual(["README", ""]);
    expect(splitName(".hidden")).toEqual([".hidden", ""]);
  });
});
