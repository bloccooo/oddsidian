// Turning a viewer's failures into plain sentences. No Obsidian imports (tested).

/** An error whose message is already written for people: shown as is. */
export class PlainError extends Error {}

/** A heavy library packed into the plugin (SheetJS, three.js) couldn't start. */
export class ViewerStartError extends Error {
  constructor(
    readonly viewer: string,
    cause: unknown
  ) {
    super(`The ${viewer} couldn't start.`, { cause });
  }
}

export const LFS_PLACEHOLDER =
  "Only a placeholder of this file is on this computer: it hasn't been downloaded yet. Sync again, or ask a teammate.";

/** A Git LFS placeholder (a tiny text file) in place of the real file (not downloaded yet). */
export function isLfsPointer(data: ArrayBuffer | string): boolean {
  if (typeof data === "string") return data.length <= 1024 && data.startsWith("version https://git-lfs");
  if (data.byteLength > 1024) return false;
  return new TextDecoder().decode(data).startsWith("version https://git-lfs");
}

/** Runs a lazy library's loader (`lazy:xlsx`, `lazy:three`); its failure becomes a ViewerStartError. */
export function startLibrary<T>(load: () => T, viewer: string): T {
  try {
    return load();
  } catch (e) {
    throw new ViewerStartError(viewer, e);
  }
}

export interface Problem {
  /** The sentence people read. */
  text: string;
  /** The technical reason, shown small underneath (null: nothing to add). */
  detail: string | null;
}

/** What to tell people about `e`. `fallback` is the sentence for anything unexpected (usually a damaged file). */
export function describeProblem(e: unknown, fallback: string): Problem {
  if (e instanceof ViewerStartError) {
    return {
      text: `The ${e.viewer} couldn't start. Restart Obsidian, or reinstall Odd Files in Odd Manager.`,
      detail: errorText(e.cause)
    };
  }
  if (e instanceof PlainError) return { text: e.message, detail: null };
  return { text: fallback, detail: errorText(e) };
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
