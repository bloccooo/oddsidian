// Warnings for big files about to be pushed. Pure (tested): no Obsidian or git here.

const MB = 1024 * 1024;
/** Over this, a file not stored with Git LFS bloats everyone's copy of the vault forever. */
export const LFS_SUGGEST_BYTES = 50 * MB;
/** Over this, a file probably doesn't belong in a knowledge base at all (LFS or not). */
export const TOO_BIG_BYTES = 500 * MB;

export interface SizedFile {
  /** Vault-relative path. */
  path: string;
  size: number;
  /** Stored with Git LFS (`filter=lfs` in .gitattributes). */
  lfs: boolean;
}

export interface LargeFile extends SizedFile {
  /** "too-big": over 500 MB. "not-lfs": over 50 MB and not stored with LFS. */
  problem: "too-big" | "not-lfs";
}

/** The files worth a warning, biggest first. */
export function largeFileProblems(files: SizedFile[]): LargeFile[] {
  const out: LargeFile[] = [];
  for (const f of files) {
    if (f.size > TOO_BIG_BYTES) out.push({ ...f, problem: "too-big" });
    else if (f.size > LFS_SUGGEST_BYTES && !f.lfs) out.push({ ...f, problem: "not-lfs" });
  }
  return out.sort((a, b) => b.size - a.size);
}

/** "52 MB", "1.2 GB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(1)} GB`;
  return `${Math.round(bytes / MB)} MB`;
}

/** The .gitattributes line that would store this kind of file with LFS, or null (no extension). */
export function lfsPatternFor(path: string): string | null {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `*${name.slice(dot).toLowerCase()}` : null;
}
