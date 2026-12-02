import { describe, expect, it } from "vitest";
import { linkPointsTo, rewriteLinks, rewriteTableLinks } from "../src/links";
import { parseTable } from "@oddsidian/shared/table";

describe("rewriteLinks", () => {
  const fn = (p: string) => (p === "Old" || p === "Folder/Old note.md" ? "New" : null);

  it("rewrites wikilinks, keeping headings and aliases", () => {
    expect(rewriteLinks("see [[Old]], [[Old#Intro|here]] and [[Other]]", fn)).toBe(
      "see [[New]], [[New#Intro|here]] and [[Other]]"
    );
  });

  it("rewrites markdown links to vault files but not URLs", () => {
    expect(rewriteLinks("[a](Folder/Old%20note.md#x) [b](https://Old)", fn)).toBe("[a](New#x) [b](https://Old)");
  });
});

describe("linkPointsTo", () => {
  it("matches the ways Obsidian can write a link", () => {
    expect(linkPointsTo("Note", "A/B/Note.md")).toBe(true);
    expect(linkPointsTo("b/note", "A/B/Note.md")).toBe(true);
    expect(linkPointsTo("A/B/Note.md", "A/B/Note.md")).toBe(true);
    expect(linkPointsTo("pic.png", "Media/pic.png")).toBe(true);
    expect(linkPointsTo("ote", "A/B/Note.md")).toBe(false);
    expect(linkPointsTo("Note", "A/B/Note.png")).toBe(false);
  });
});

describe("rewriteTableLinks", () => {
  it("only touches text cells and reports changes", () => {
    const t = parseTable(
      '{"column":"a","name":"A","type":"text"}\n{"column":"b","name":"B","type":"longtext"}\n{"row":"r1","a":"[[Old]]","b":"x\\n[[Old|y]]"}'
    );
    expect(rewriteTableLinks(t, (p) => (p === "Old" ? "New" : null))).toBe(true);
    expect(t.rows[0]!.cells).toEqual({ a: "[[New]]", b: "x\n[[New|y]]" });
    expect(rewriteTableLinks(t, () => null)).toBe(false);
  });
});
