// Taking a file type over from one of Obsidian's own views (e.g. .svg from "image"), and giving
// it back. Uses Obsidian's private view registry; every call is guarded. No Obsidian imports (tested).

export interface ViewRegistryLike {
  typeByExtension?: Record<string, string>;
  registerExtensions?: (extensions: string[], type: string) => void;
  unregisterExtensions?: (extensions: string[]) => void;
}

/**
 * Moves `extension` from Obsidian's `from` view to our `to` view. Returns a function that gives it
 * back, or null (nothing changed) when the registry isn't readable or someone else owns it.
 */
export function takeOverExtension(
  registry: ViewRegistryLike | null | undefined,
  extension: string,
  from: string,
  to: string
): (() => void) | null {
  const reg = registry;
  if (!reg?.typeByExtension || !reg.registerExtensions || !reg.unregisterExtensions) return null;
  if (reg.typeByExtension[extension] !== from) return null;
  try {
    reg.unregisterExtensions([extension]);
    reg.registerExtensions([extension], to);
  } catch {
    giveBack(reg, extension, from);
    return null;
  }
  return () => {
    // Only if it's still ours: another plugin may have claimed it meanwhile.
    if (reg.typeByExtension?.[extension] === to) giveBack(reg, extension, from);
  };
}

function giveBack(reg: ViewRegistryLike, extension: string, from: string) {
  try {
    if (reg.typeByExtension?.[extension] !== undefined) reg.unregisterExtensions?.([extension]);
    reg.registerExtensions?.([extension], from);
  } catch {
    // Nothing more we can do; Obsidian restores its own views on restart.
  }
}
