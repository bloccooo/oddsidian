// A photo taken elsewhere (phone, Photo Booth…), used instead of the live camera.
import { fromHeic } from "./heic";
import { type Pixels, createPixels } from "./warp";

/** Longest side kept: plenty for the saved picture, and light enough to work on. */
const MAX_SIDE = 4096;

const isHeic = (file: { name: string; type: string }) => /\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type);

/** The first picture among dropped, pasted or chosen files. */
export function pictureIn<T extends { name: string; type: string }>(files: ArrayLike<T> | null | undefined): T | null {
  return Array.from(files ?? []).find((f) => f.type.startsWith("image/") || isHeic(f)) ?? null;
}

export async function readPhoto(file: File): Promise<Pixels> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    // iPhone photos are often HEIC, which Obsidian can't open by itself.
    if (!isHeic(file)) throw e;
    bitmap = await createImageBitmap(await fromHeic(file));
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  // Paper is white: a see-through picture mustn't turn black.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const out = createPixels(canvas.width, canvas.height);
  out.data.set(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  return out;
}
