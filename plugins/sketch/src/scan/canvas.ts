// Between the browser's canvases and our plain pixels.
import { type Pixels, createPixels } from "./warp";

export function toCanvas(p: Pixels, canvas = document.createElement("canvas")): HTMLCanvasElement {
  canvas.width = p.width;
  canvas.height = p.height;
  const image = new ImageData(p.width, p.height);
  image.data.set(p.data);
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  return canvas;
}

export function grabFrame(video: HTMLVideoElement): Pixels {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(video, 0, 0);
  const out = createPixels(canvas.width, canvas.height);
  out.data.set(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  return out;
}

export async function toWebp(p: Pixels, quality = 0.85): Promise<ArrayBuffer> {
  const canvas = toCanvas(p);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (!blob) throw new Error("couldn't encode the picture");
  return blob.arrayBuffer();
}
