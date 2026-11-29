export type ChangeKind = "added" | "modified" | "deleted" | "renamed" | "untracked" | "conflicted";

export interface FileChange {
  path: string;
  /** Original path for renames. */
  from?: string;
  kind: ChangeKind;
}

const CONFLICT_CODES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/** Parse `git status --porcelain=v1 -z` output. */
export function parsePorcelainZ(out: string): FileChange[] {
  const parts = out.split("\0");
  const changes: FileChange[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const filePath = entry.slice(3);
    const x = xy[0]!;
    const y = xy[1]!;
    if (x === "R" || x === "C") {
      // Renames/copies are followed by the original path as a separate NUL field.
      const from = parts[++i];
      changes.push({ path: filePath, from, kind: "renamed" });
      continue;
    }
    let kind: ChangeKind;
    if (CONFLICT_CODES.has(xy)) kind = "conflicted";
    else if (xy === "??") kind = "untracked";
    else if (x === "A") kind = "added";
    else if (x === "D" || y === "D") kind = "deleted";
    else kind = "modified";
    changes.push({ path: filePath, kind });
  }
  return changes;
}
