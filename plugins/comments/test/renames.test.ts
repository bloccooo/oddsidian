import { describe, expect, it } from "vitest";
import { type GitRead, findRenamed, followRenames, parseRenames, renameLogArgs } from "../src/renames";

// Real output of `git log -M --diff-filter=R --name-status -z --format=` (newest first) after:
// "Héro a.md" → "B.md" and folder d/ → e/ in one commit, then "B.md" → "f.md".
const LOG = "R100\0B.md\0f.md\0R100\0Héro a.md\0B.md\0R100\0d/p.png\0e/p.png\0";

describe("parseRenames / followRenames", () => {
  it("reads NUL-separated rename lines, oldest first", () => {
    expect(parseRenames(LOG)).toEqual([
      ["d/p.png", "e/p.png"],
      ["Héro a.md", "B.md"],
      ["B.md", "f.md"]
    ]);
    expect(parseRenames("")).toEqual([]);
  });

  it("follows a chain of renames, and says null when nothing moved", () => {
    const renames = parseRenames(LOG);
    expect(followRenames("Héro a.md", renames)).toBe("f.md");
    expect(followRenames("d/p.png", renames)).toBe("e/p.png");
    expect(followRenames("x.md", renames)).toBeNull();
    // Renamed and back again: it's where it was.
    expect(
      followRenames("A.md", [
        ["A.md", "B.md"],
        ["B.md", "A.md"]
      ])
    ).toBeNull();
  });
});

describe("findRenamed", () => {
  const created = "2026-12-01T10:00:00.000Z";
  const exists = (p: string) => ["f.md", "e/p.png"].includes(p);

  it("asks git for renames since well before the oldest lost thread", async () => {
    let asked: string[] = [];
    const git: GitRead = async (args) => {
      asked = args;
      return { code: 0, stdout: LOG, stderr: "" };
    };
    const found = await findRenamed(
      git,
      [
        { path: "Héro a.md", created },
        { path: "d/p.png", created },
        { path: "deleted.md", created }
      ],
      exists
    );
    expect(Object.fromEntries(found)).toEqual({ "Héro a.md": "f.md", "d/p.png": "e/p.png" });
    expect(asked).toEqual(renameLogArgs(Date.parse(created) - 30 * 24 * 3600_000));
  });

  it("only moves a thread to a file that exists now", async () => {
    const git: GitRead = async () => ({ code: 0, stdout: LOG, stderr: "" });
    const found = await findRenamed(git, [{ path: "Héro a.md", created }], () => false);
    expect(found.size).toBe(0);
  });

  it("finds nothing when git fails (no repository, no Git Sync)", async () => {
    const git: GitRead = async () => ({ code: 128, stdout: "", stderr: "fatal: not a git repository" });
    expect((await findRenamed(git, [{ path: "Héro a.md", created }], exists)).size).toBe(0);
  });

  it("doesn't ask git when nothing is lost", async () => {
    const git: GitRead = async () => {
      throw new Error("should not run");
    };
    expect((await findRenamed(git, [], exists)).size).toBe(0);
  });
});
