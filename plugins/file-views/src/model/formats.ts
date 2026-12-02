// 3D file types and finding the files a model refers to (textures, .bin, .mtl).
// No Obsidian or three.js imports (tested).

export const MODEL_EXTENSIONS = ["glb", "gltf", "fbx", "obj", "stl", "dae"];

/**
 * Prefix for the "folder" handed to three.js loaders. They glue it in front of every file a model
 * refers to; our URL hook (see load.ts) turns that back into a vault file.
 */
export const VAULT_URL = "odd-vault:/";

export function vaultBase(folder: string): string {
  return folder === "" || folder === "/" ? VAULT_URL : `${VAULT_URL}${folder}/`;
}

/** Joins and cleans a path ("a/b/../c" → "a/c"); null if it climbs out of the vault. */
export function joinPath(folder: string, relative: string): string | null {
  const out: string[] = folder === "" || folder === "/" ? [] : folder.split("/");
  for (const part of relative.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

/**
 * The vault file a model refers to. Exporters write all sorts of paths: relative, with
 * backslashes, URL-encoded, or absolute paths from the artist's computer ("C:\Users\…\wood.png").
 * Tries the path as written, then the bare file name next to the model, then in a
 * "textures" folder next to it.
 */
export function findResource(folder: string, reference: string, exists: (path: string) => boolean): string | null {
  let ref = reference.trim().replace(/\\/g, "/");
  try {
    ref = decodeURIComponent(ref);
  } catch {
    // Not URL-encoded after all: keep it as written.
  }
  const absolute = /^([a-z]:)?\//i.test(ref);
  const candidates: (string | null)[] = [];
  if (!absolute) candidates.push(joinPath(folder, ref));
  const name = ref.split("/").pop() ?? "";
  if (name) {
    candidates.push(joinPath(folder, name));
    candidates.push(joinPath(folder, `textures/${name}`), joinPath(folder, `Textures/${name}`));
  }
  for (const c of candidates) if (c !== null && c !== "" && exists(c)) return c;
  return null;
}

/** A Git LFS placeholder instead of the real file (the big file wasn't downloaded). */
export function isLfsPointer(data: ArrayBuffer): boolean {
  if (data.byteLength > 1024) return false;
  return new TextDecoder().decode(data).startsWith("version https://git-lfs");
}

/** The material files an OBJ asks for (`mtllib name.mtl`, possibly with spaces in the name). */
export function mtlLibraries(objText: string): string[] {
  const out: string[] = [];
  for (const m of objText.matchAll(/^\s*mtllib\s+(.+?)\s*$/gm)) out.push(m[1]!);
  return out;
}

/** How far the camera must be to see a sphere of this radius, with a little margin. */
export function cameraDistance(radius: number, fovDegrees: number, aspect: number): number {
  const vertical = (fovDegrees * Math.PI) / 180;
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * Math.max(aspect, 0.01));
  const fov = Math.min(vertical, horizontal);
  return (radius / Math.sin(fov / 2)) * 1.1;
}
