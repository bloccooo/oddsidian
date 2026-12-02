// Pure helper (tested).

/** Guesses the file's indentation (tabs, 2 or 4 spaces) so Tab inserts the same thing. */
export function detectIndent(text: string): string {
  let tabs = 0;
  const spaces = new Map<number, number>();
  for (const line of text.split("\n", 2000)) {
    if (line.startsWith("\t")) tabs++;
    else {
      const m = /^( +)\S/.exec(line);
      if (m?.[1]) spaces.set(m[1].length, (spaces.get(m[1].length) ?? 0) + 1);
    }
  }
  const spaceLines = [...spaces.values()].reduce((a, b) => a + b, 0);
  if (tabs > spaceLines) return "\t";
  if (spaceLines === 0) return "  ";
  const two = (spaces.get(2) ?? 0) + (spaces.get(6) ?? 0);
  const four = (spaces.get(4) ?? 0) + (spaces.get(8) ?? 0);
  return four > two ? "    " : "  ";
}
