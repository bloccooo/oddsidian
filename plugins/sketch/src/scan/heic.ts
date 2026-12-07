// HEIC → JPEG with `sips`, which every Mac has.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

export async function fromHeic(file: Blob): Promise<Blob> {
  const folder = await mkdtemp(path.join(tmpdir(), "odd-sketch-"));
  try {
    const from = path.join(folder, "photo.heic");
    const to = path.join(folder, "photo.jpg");
    await writeFile(from, new Uint8Array(await file.arrayBuffer()));
    await promisify(execFile)("/usr/bin/sips", ["-s", "format", "jpeg", from, "--out", to], { timeout: 20_000 });
    return new Blob([new Uint8Array(await readFile(to))], { type: "image/jpeg" });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
