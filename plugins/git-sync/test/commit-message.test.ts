import { describe, expect, it } from "vitest";
import { suggestCommitMessage as msg } from "../src/commit-message";
import type { FileChange } from "../src/git/status";

const m = (path: string): FileChange => ({ path, kind: "modified" });
const a = (path: string): FileChange => ({ path, kind: "untracked" });
const d = (path: string): FileChange => ({ path, kind: "deleted" });
const r = (from: string, path: string): FileChange => ({ path, from, kind: "renamed" });

describe("suggestCommitMessage", () => {
  it("names single changes", () => {
    expect(msg([m("Lore/Characters.md")])).toBe("Edit Characters");
    expect(msg([a("Art/Moodboard.png")])).toBe("Add Moodboard.png");
    expect(msg([d("old.md")])).toBe("Delete old");
    expect(msg([r("Draft.md", "Lore/Lore intro.md")])).toBe("Rename Draft → Lore intro");
  });

  it("lists a few files grouped by kind, edits first", () => {
    expect(msg([a("Art/Moodboard.png"), m("Lore/Characters.md"), m("Lore.md")])).toBe(
      "Edit Characters, Lore; add Moodboard.png"
    );
  });

  it("counts many files and names their top folders", () => {
    const many = [...Array.from({ length: 12 }, (_, i) => m(`Lore/n${i}.md`)), m("Art/x.md")];
    many.push(a("Art/1.png"), a("Art/2.png"), a("Lore/3.png"));
    expect(msg(many)).toBe("Edit 13 files in Lore, Art; add 3");
  });

  it("says 'N folders' when changes are spread out", () => {
    expect(msg([m("A/1.md"), m("B/2.md"), m("C/3.md"), m("D/4.md")])).toBe("Edit 4 files in 4 folders");
  });

  it("falls back to counts when names would be too long", () => {
    const long = "A very long note title that goes on and on and on";
    expect(msg([m(`${long} 1.md`), m(`${long} 2.md`)])).toBe("Edit 2 files");
  });

  it("handles hidden settings files", () => {
    expect(msg([m(".obsidian/app.json")])).toBe("Update vault settings");
    expect(msg([m("Lore.md"), m(".obsidian/app.json")])).toBe("Edit Lore; update vault settings");
    expect(msg([m(".comments/abc123.json")])).toBe("Update comments");
    expect(msg([m("Lore.md"), m(".comments/abc123.json"), m(".obsidian/app.json")])).toBe(
      "Edit Lore; update comments, update vault settings"
    );
    expect(msg([m(".people/ada-k3f9.json")])).toBe("Update team profiles");
    expect(msg([m(".shares/press-kit.json")])).toBe("Update shares");
  });

  it("keeps 'edits' when there is nothing to describe", () => {
    expect(msg([])).toBe("edits");
  });
});
