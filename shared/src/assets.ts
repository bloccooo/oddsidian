// "Asset" files: pictures (SVG included), video, audio and 3D models. Media you look at, not
// files you type in: not notes, canvases, tables, code, spreadsheets, PDFs… Pure.
//
// Used by Odd Files (size/length in the status bar, ⌘I File info) and Odd Keys (⌘I shares the
// key with italic: File info on assets, italic while typing).

export const IMAGE_EXTENSIONS: readonly string[] = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];
export const VIDEO_EXTENSIONS: readonly string[] = ["mp4", "webm", "mov", "ogv", "mkv", "m4v"];
export const AUDIO_EXTENSIONS: readonly string[] = ["mp3", "wav", "m4a", "ogg", "flac", "aac", "3gp"];
export const MODEL_EXTENSIONS: readonly string[] = ["glb", "gltf", "fbx", "obj", "stl", "dae"];

const ASSETS = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...MODEL_EXTENSIONS]);

/** Whether a file with this extension (no dot, any case) is an asset. */
export function isAsset(extension: string): boolean {
  return ASSETS.has(extension.toLowerCase());
}
