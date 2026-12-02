// Line-by-line resolution of a text conflict (phase 2). `git merge-file` merges the three
// versions twice: once settling every clash with *my* lines, once with the *teammate's*. Lines
// that don't clash are combined the same way in both, so the only differences between the two
// documents are the real clashes. The resolver shows them side by side.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitResult } from "./exec";

export interface TextVersions {
  /** Combined, each clash settled with my lines. The result starts as this. */
  mine: string;
  /** Combined, each clash settled with the teammate's lines. */
  theirs: string;
  /** How many places clash (git's count). */
  clashes: number;
  /** Line break used by the file: the editor works with "\n", the result is written with this. */
  lineBreak: "\n" | "\r\n";
}

/** Runs git (the repo's `run`: no throw, callers inspect `code`). */
export type GitRunner = (args: string[]) => Promise<GitResult>;

/**
 * Build the two combined documents. Null when git can't merge them as text (binary content).
 * Temporary files only (works with git 2.38; `--object-id` would need 2.43).
 */
export async function mergeTexts(
  run: GitRunner,
  base: string,
  mine: string,
  theirs: string
): Promise<TextVersions | null> {
  const dir = await mkdtemp(join(tmpdir(), "odd-git-merge-"));
  try {
    const files = { mine: join(dir, "mine"), base: join(dir, "base"), theirs: join(dir, "theirs") };
    await Promise.all([
      writeFile(files.mine, mine, "utf8"),
      writeFile(files.base, base, "utf8"),
      writeFile(files.theirs, theirs, "utf8")
    ]);
    const merge = (flag: string[]) =>
      run([
        "merge-file",
        "-p",
        ...flag,
        "-L",
        "yours",
        "-L",
        "base",
        "-L",
        "theirs",
        files.mine,
        files.base,
        files.theirs
      ]);
    const [plain, m, t] = await Promise.all([merge([]), merge(["--ours"]), merge(["--theirs"])]);
    // Exit code: number of clashes (0–127); negative/255 = error (e.g. binary files).
    if (!ok(plain) || !ok(m) || !ok(t) || m.code !== 0 || t.code !== 0) return null;
    return {
      mine: toLf(m.stdout),
      theirs: toLf(t.stdout),
      clashes: plain.code,
      lineBreak: lineBreakOf(mine)
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function ok(r: GitResult): boolean {
  return r.code >= 0 && r.code < 128;
}

/** "\r\n" when most line breaks in the file are Windows-style, else "\n". */
export function lineBreakOf(text: string): "\n" | "\r\n" {
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const lf = (text.match(/\n/g)?.length ?? 0) - crlf;
  return crlf > lf ? "\r\n" : "\n";
}

export function toLf(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

/** Back to the file's own line breaks before saving. */
export function withLineBreak(text: string, lineBreak: "\n" | "\r\n"): string {
  return lineBreak === "\n" ? text : text.replace(/\r?\n/g, "\r\n");
}

// ---------------------------------------------------------------- per-clash edits

/**
 * A clash as CodeMirror's merge view reports it: whole lines of the teammate's document (A)
 * and of the result (B). `to` may be one past the end of the document when the clash runs to
 * the last line and that line has no final line break.
 */
export interface ClashRange {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

/** One edit of the result document. */
export interface DocEdit {
  from: number;
  to: number;
  insert: string;
}

/** The clash's lines in a document, always ending with a line break (empty if none). */
function linesOf(doc: string, from: number, to: number): string {
  if (from >= to) return "";
  const text = doc.slice(from, Math.min(to, doc.length));
  return to > doc.length && !text.endsWith("\n") ? `${text}\n` : text;
}

/** Replace whole lines [from, to) of `doc` with `lines` (which end with a line break). */
function replaceLines(doc: string, from: number, to: number, lines: string): DocEdit {
  if (from > doc.length || (from === doc.length && doc.length > 0 && !doc.endsWith("\n"))) {
    // After a last line without a line break: start a new line, don't add a final one.
    return { from: doc.length, to: doc.length, insert: lines ? `\n${lines.replace(/\n$/, "")}` : "" };
  }
  if (to > doc.length) return { from, to: doc.length, insert: lines.replace(/\n$/, "") };
  return { from, to, insert: lines };
}

/** "Use Ada's": the clash's lines in the result become the teammate's. */
export function useTheirsEdit(a: string, b: string, c: ClashRange): DocEdit {
  return replaceLines(b, c.fromB, c.toB, linesOf(a, c.fromA, c.toA));
}

/** "Keep both": the teammate's lines are added right after mine. */
export function keepBothEdit(a: string, b: string, c: ClashRange): DocEdit {
  return replaceLines(b, c.toB, c.toB, linesOf(a, c.fromA, c.toA));
}

export function applyEdit(doc: string, e: DocEdit): string {
  return doc.slice(0, e.from) + e.insert + doc.slice(e.to);
}
