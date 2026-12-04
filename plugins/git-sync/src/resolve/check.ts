// Checks a line-by-line result before it's used, for files with a structure Odd plugins read
// back. Only .table for now: a broken line there makes the table unreadable for the whole team.
import { extensionOf } from "@oddsidian/shared";
import { TableFormatError, parseTable } from "@oddsidian/shared/table";

/** Why `content` can't be saved at `path`, in plain words; null when it's fine. */
export function resultProblem(path: string, content: string): string | null {
  if (extensionOf(path) !== "table") return null;
  try {
    parseTable(content);
    return null;
  } catch (e) {
    const why = e instanceof TableFormatError ? ` ${e.message}` : "";
    return `This isn't a valid table any more.${why} Undo your last edits on the right (⌘Z / Ctrl+Z), then click Use this version again.`;
  }
}
