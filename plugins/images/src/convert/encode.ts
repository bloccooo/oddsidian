// Re-encoding a picture as WebP with the browser's own encoder (canvas). Keeps transparency;
// animated files must be filtered out before (see isAnimated): canvas keeps only frame one.
import { extensionOf, isAnimated, targetSize } from "./rules";

export interface EncodeOptions {
  /** Longest side in px; bigger pictures are scaled down. */
  maxSide: number;
  /** 1–100. */
  quality: number;
}

export type EncodeResult =
  | { kind: "converted"; bytes: ArrayBuffer; width: number; height: number }
  | { kind: "skipped"; reason: "animated" | "unreadable" | "not-smaller" | "already-fine" | "no-webp-encoder" };

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  webp: "image/webp"
};

export async function encodeWebp(bytes: ArrayBuffer, path: string, opts: EncodeOptions): Promise<EncodeResult> {
  if (isAnimated(new Uint8Array(bytes))) return { kind: "skipped", reason: "animated" };
  const ext = extensionOf(path);

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: MIME[ext] ?? "" }));
  } catch {
    return { kind: "skipped", reason: "unreadable" };
  }
  try {
    const size = targetSize(bitmap.width, bitmap.height, opts.maxSide);
    const shrinks = size.width < bitmap.width;
    // Already WebP and small enough: re-encoding would only lose quality.
    if (ext === "webp" && !shrinks) return { kind: "skipped", reason: "already-fine" };

    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { kind: "skipped", reason: "unreadable" };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);

    const quality = Math.min(100, Math.max(1, opts.quality)) / 100;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    canvas.width = canvas.height = 0; // free the pixels now, not at the next GC
    // Some browsers (Safari, i.e. Obsidian on iPhone/iPad) quietly hand back a PNG instead.
    if (!blob || blob.type !== "image/webp") return { kind: "skipped", reason: "no-webp-encoder" };
    if (blob.size >= bytes.byteLength) return { kind: "skipped", reason: "not-smaller" };
    return { kind: "converted", bytes: await blob.arrayBuffer(), width: size.width, height: size.height };
  } finally {
    bitmap.close();
  }
}
