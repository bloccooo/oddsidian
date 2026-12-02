// Line-by-line resolution (phase 2): the two combined documents built with `git merge-file`,
// and the per-clash edits on CodeMirror's chunks.
import { Chunk } from "@codemirror/merge";
import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { runGit } from "../src/git/exec";
import {
  type TextVersions,
  applyEdit,
  keepBothEdit,
  lineBreakOf,
  mergeTexts,
  useTheirsEdit,
  withLineBreak
} from "../src/git/text-merge";
import { ConflictSession } from "../src/resolve/session";

const run = (args: string[]) => runGit("git", process.cwd(), args);
const merge = (base: string, mine: string, theirs: string) => mergeTexts(run, base, mine, theirs);

const lines = (...l: string[]) => l.map((x) => `${x}\n`).join("");

describe("mergeTexts", () => {
  it("one clash: the two documents differ only there", async () => {
    const v = (await merge(lines("a", "b", "c"), lines("a", "B mine", "c"), lines("a", "B theirs", "c")))!;
    expect(v).toEqual<TextVersions>({
      mine: lines("a", "B mine", "c"),
      theirs: lines("a", "B theirs", "c"),
      clashes: 1,
      lineBreak: "\n"
    });
  });

  it("two clashes (git joins clashes only a few lines apart into one)", async () => {
    const mid = ["3", "4", "5", "6", "7", "8"];
    const base = lines("1", "2", ...mid, "9", "10");
    const mine = lines("1", "2m", ...mid, "9m", "10");
    const theirs = lines("1", "2t", ...mid, "9t", "10");
    const v = (await merge(base, mine, theirs))!;
    expect(v.clashes).toBe(2);
    expect(v.mine).toBe(mine);
    expect(v.theirs).toBe(theirs);
  });

  it("a clash next to a change that doesn't clash: that change is in both documents", async () => {
    const base = lines("1", "2", "3", "4", "5", "6", "7");
    const mine = lines("1", "2m", "3", "4", "5", "6", "7m");
    const theirs = lines("1", "2t", "3", "4", "5t", "6", "7");
    const v = (await merge(base, mine, theirs))!;
    expect(v.clashes).toBe(1);
    expect(v.mine).toBe(lines("1", "2m", "3", "4", "5t", "6", "7m"));
    expect(v.theirs).toBe(lines("1", "2t", "3", "4", "5t", "6", "7m"));
  });

  it("both sides add lines at the end", async () => {
    const v = (await merge(lines("a"), lines("a", "mine"), lines("a", "theirs")))!;
    expect(v.clashes).toBe(1);
    expect(v.mine).toBe(lines("a", "mine"));
    expect(v.theirs).toBe(lines("a", "theirs"));
  });

  it("both created the file (no common version)", async () => {
    const v = (await merge("", lines("x", "mine"), lines("x", "theirs")))!;
    expect(v.clashes).toBeGreaterThan(0);
    expect(v.mine).toContain("mine");
    expect(v.mine).not.toContain("theirs");
    expect(v.theirs).toContain("theirs");
  });

  it("Windows line breaks: worked on as \\n, written back as \\r\\n", async () => {
    const crlf = (...l: string[]) => l.map((x) => `${x}\r\n`).join("");
    const v = (await merge(crlf("a", "b", "c"), crlf("a", "B mine", "c"), crlf("a", "B theirs", "c")))!;
    expect(v.lineBreak).toBe("\r\n");
    expect(v.mine).toBe(lines("a", "B mine", "c"));
    expect(withLineBreak(v.theirs, v.lineBreak)).toBe(crlf("a", "B theirs", "c"));
  });

  it("binary content isn't merged as text", async () => {
    expect(await merge("a\0b", "a\0c", "a\0d")).toBeNull();
  });

  it("lineBreakOf picks the most common style", () => {
    expect(lineBreakOf("a\nb\n")).toBe("\n");
    expect(lineBreakOf("a\r\nb\r\nc\n")).toBe("\r\n");
    expect(lineBreakOf("")).toBe("\n");
  });
});

/** Apply an edit to the first clash CodeMirror finds between a (theirs) and b (result). */
function onFirstClash(a: string, b: string, edit: typeof useTheirsEdit, index = 0): string {
  const chunks = Chunk.build(Text.of(a.split("\n")), Text.of(b.split("\n")));
  const c = chunks[index]!;
  return applyEdit(b, edit(a, b, c));
}

describe("per-clash edits", () => {
  const theirs = lines("a", "B theirs", "c", "d", "e", "F theirs", "g");
  const mine = lines("a", "B mine", "c", "d", "e", "F mine", "g");

  it("Use theirs replaces only that clash", () => {
    expect(onFirstClash(theirs, mine, useTheirsEdit)).toBe(lines("a", "B theirs", "c", "d", "e", "F mine", "g"));
    expect(onFirstClash(theirs, mine, useTheirsEdit, 1)).toBe(lines("a", "B mine", "c", "d", "e", "F theirs", "g"));
  });

  it("Keep both puts theirs right after mine", () => {
    expect(onFirstClash(theirs, mine, keepBothEdit)).toBe(
      lines("a", "B mine", "B theirs", "c", "d", "e", "F mine", "g")
    );
  });

  it("theirs has extra lines: adding them", () => {
    expect(onFirstClash(lines("a", "new", "b"), lines("a", "b"), useTheirsEdit)).toBe(lines("a", "new", "b"));
  });

  it("only mine has the lines: removing them", () => {
    expect(onFirstClash(lines("a", "b"), lines("a", "mine", "b"), useTheirsEdit)).toBe(lines("a", "b"));
  });

  it("clash on a last line without a final line break", () => {
    expect(onFirstClash("a\ntheirs", "a\nmine", useTheirsEdit)).toBe("a\ntheirs");
    expect(onFirstClash("a\ntheirs", "a\nmine", keepBothEdit)).toBe("a\nmine\ntheirs");
  });

  it("clash at the end, both with final line breaks", () => {
    expect(onFirstClash(lines("a", "theirs"), lines("a", "mine"), keepBothEdit)).toBe(lines("a", "mine", "theirs"));
  });
});

describe("drafts in the session", () => {
  function session() {
    let saved: unknown = null;
    let notified = 0;
    const s = new ConflictSession({ load: () => saved, save: (d) => (saved = d) });
    s.onChange(() => notified++);
    s.start([{ path: "n.md", base: "b", ours: "o", theirs: "t", kind: "text", teammate: "Ada" }]);
    return { s, notified: () => notified, saved: () => saved };
  }

  it("editing is saved without redrawing, and re-marks a chosen file", () => {
    const { s, notified, saved } = session();
    const before = notified();
    s.setDraft("n.md", "draft 1");
    expect(notified()).toBe(before);
    expect(JSON.stringify(saved())).toContain("draft 1");

    s.choose("n.md", { pick: "custom", content: "draft 1" });
    expect(s.done).toBe(true);
    s.setDraft("n.md", "draft 1"); // same text: nothing changes
    expect(s.done).toBe(true);
    s.setDraft("n.md", "draft 2");
    expect(s.done).toBe(false);
    expect(s.file("n.md")?.draft).toBe("draft 2");
  });

  it("editing after a whole-file choice re-marks it too", () => {
    const { s } = session();
    s.choose("n.md", { pick: "ours" });
    s.setDraft("n.md", "x");
    expect(s.file("n.md")?.choice).toBeNull();
  });

  it("a draft survives while the versions stay the same, and is dropped when they change", () => {
    const { s } = session();
    s.setDraft("n.md", "keep me");
    s.reconcile([{ path: "n.md", base: "b", ours: "o", theirs: "t", kind: "text", teammate: "Ada" }]);
    expect(s.file("n.md")?.draft).toBe("keep me");
    s.reconcile([{ path: "n.md", base: "b", ours: "o", theirs: "t2", kind: "text", teammate: "Ada" }]);
    expect(s.file("n.md")?.draft).toBeUndefined();
  });
});
