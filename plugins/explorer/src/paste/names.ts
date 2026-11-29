// Pure naming helpers for pasting (tested).

/** "Art.png" taken → "Art 2.png", then "Art 3.png"… Folders and dot-files keep their name intact. */
export function uniqueName(name: string, taken: (candidate: string) => boolean): string {
  if (!taken(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 2; ; i++) {
    const candidate = `${stem} ${i}${ext}`;
    if (!taken(candidate)) return candidate;
  }
}

/** Is `inner` the same as, or inside, `outer`? (Prevents copying a folder into itself.) */
export function isInside(inner: string, outer: string, sep = "/"): boolean {
  const norm = (p: string) => p.replace(/[\\/]+$/, "");
  const a = norm(inner);
  const b = norm(outer);
  return a === b || a.startsWith(b + sep);
}

/** "Pasted image 20261129-143005.png" */
export function pastedImageName(date: Date, ext = "png"): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `Pasted image ${stamp}.${ext}`;
}
