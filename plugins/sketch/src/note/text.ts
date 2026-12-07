// File names and where an embed goes in a note. Pure.

/** "Sketch 2026-12-07 14.32.05.svg" */
export function fileName(kind: "Sketch" | "Scan", extension: string, when: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`;
  const time = `${two(when.getHours())}.${two(when.getMinutes())}.${two(when.getSeconds())}`;
  return `${kind} ${day} ${time}.${extension}`;
}

/**
 * The text to insert at column `ch` of `line` so the picture sits on a line of its own,
 * and the cursor can carry on below it.
 */
export function blockInsert(line: string, ch: number, embed: string): string {
  const before = line.slice(0, ch).trim() ? "\n" : "";
  return `${before}${embed}\n`;
}

/** The same at the end of a whole note (used when the note is in reading view). */
export function appendBlock(note: string, embed: string): string {
  if (!note) return `${embed}\n`;
  const gap = note.endsWith("\n\n") ? "" : note.endsWith("\n") ? "\n" : "\n\n";
  return `${note}${gap}${embed}\n`;
}
