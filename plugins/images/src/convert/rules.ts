// Which pictures get turned into WebP, and how big. Pure helpers (tested), no Obsidian imports.

/** Formats the browser can decode and that are worth re-encoding. SVG and AVIF never are. */
const CONVERTIBLE = new Set(["png", "jpg", "jpeg", "gif", "bmp", "webp"]);

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** `photo.raw.jpg`, `sheet.raw.png`…: the team's way of saying "keep this file exactly as is". */
export function isRawName(path: string): boolean {
  return /\.raw\.[^./]+$/i.test(path);
}

/** Worth looking at (still has to pass the animation and size checks). */
export function isCandidate(path: string): boolean {
  return CONVERTIBLE.has(extensionOf(path)) && !isRawName(path);
}

/** Size after fitting the long side into `maxSide` (never enlarged). */
export function targetSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const long = Math.max(width, height);
  if (maxSide <= 0 || long <= maxSide) return { width, height };
  const scale = maxSide / long;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** `Art/a.png` → `Art/a.webp`; `taken` says whether a path already exists. */
export function webpPath(path: string, taken: (p: string) => boolean): string {
  const slash = path.lastIndexOf("/");
  const dir = path.slice(0, slash + 1);
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  let candidate = `${dir}${base}.webp`;
  for (let i = 1; taken(candidate) && candidate !== path; i++) candidate = `${dir}${base} ${i}.webp`;
  return candidate;
}

/** Name for a picture pasted from the clipboard, like Obsidian's own ("Pasted image 20261129153012"). */
export function pastedName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  return `Pasted image ${stamp}`;
}

/**
 * Does the file hold more than one frame (GIF, APNG, animated WebP)? The browser's encoder
 * would keep only the first one, so animated files are left alone. When in doubt (file looks
 * broken), says yes: leaving a file alone is always safe.
 */
export function isAnimated(bytes: Uint8Array): boolean {
  const ascii = (at: number, len: number) => String.fromCharCode(...bytes.subarray(at, at + len));
  if (ascii(0, 4) === "GIF8") return gifFrames(bytes) !== 1;
  if (bytes[0] === 0x89 && ascii(1, 3) === "PNG") return pngHasAnimation(bytes);
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return webpHasAnimation(bytes);
  return false;
}

/** Number of frames in a GIF, or -1 if the file can't be read. */
export function gifFrames(b: Uint8Array): number {
  if (b.length < 13) return -1;
  let i = 13;
  if (b[10]! & 0x80) i += 3 * (1 << ((b[10]! & 0x07) + 1)); // global colour table
  const skipSubBlocks = () => {
    while (i < b.length) {
      const len = b[i++]!;
      if (len === 0) return true;
      i += len;
    }
    return false;
  };
  let frames = 0;
  while (i < b.length) {
    const block = b[i++];
    if (block === 0x3b) return frames; // trailer
    if (block === 0x21) {
      i++; // extension label
      if (!skipSubBlocks()) return -1;
    } else if (block === 0x2c) {
      if (i + 9 > b.length) return -1;
      const flags = b[i + 8]!;
      i += 9;
      if (flags & 0x80) i += 3 * (1 << ((flags & 0x07) + 1)); // local colour table
      i++; // LZW minimum code size
      if (!skipSubBlocks()) return -1;
      frames++;
      if (frames > 1) return frames;
    } else {
      return -1;
    }
  }
  return frames > 0 ? frames : -1;
}

/** APNG = a PNG with an `acTL` chunk before the image data. */
function pngHasAnimation(b: Uint8Array): boolean {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 8;
  while (i + 8 <= b.length) {
    const len = view.getUint32(i);
    const type = String.fromCharCode(b[i + 4]!, b[i + 5]!, b[i + 6]!, b[i + 7]!);
    if (type === "acTL") return true;
    if (type === "IDAT" || type === "IEND") return false;
    i += 12 + len;
  }
  return true; // truncated: don't touch
}

/** Animated WebP: `VP8X` header with the animation flag, or an `ANIM` chunk. */
function webpHasAnimation(b: Uint8Array): boolean {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 12;
  while (i + 8 <= b.length) {
    const type = String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!);
    const len = view.getUint32(i + 4, true);
    if (type === "VP8X") return (b[i + 8]! & 0x02) !== 0;
    if (type === "ANIM" || type === "ANMF") return true;
    if (type === "VP8 " || type === "VP8L") return false;
    i += 8 + len + (len & 1);
  }
  return true;
}

/** Human size: 1.2 MB, 340 KB. */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** What "Make pictures smaller" did, file by file (bytes saved in `saved`). */
export interface ByHandCount {
  converted: number;
  saved: number;
  animated: number;
  unreadable: number;
  noEncoder: number;
  failed: number;
}

/** The notice after "Make pictures smaller": what was done, and what was left as it was and why. */
export function byHandSummary(c: ByHandCount): string {
  if (c.noEncoder > 0 && c.converted === 0) return "This device can't make WebP pictures: nothing was changed.";
  const pictures = (n: number) => (n === 1 ? "1 picture" : `${n} pictures`);
  const problems = c.unreadable + c.failed;
  const parts = [
    c.converted > 0
      ? `Made ${pictures(c.converted)} smaller (${formatBytes(c.saved)} saved).`
      : problems > 0 || c.animated > 0
        ? "No picture was made smaller."
        : "Nothing to make smaller: the pictures are already small."
  ];
  if (c.animated) parts.push(`${c.animated} animated left as they are.`);
  if (c.unreadable) {
    parts.push(
      `${pictures(c.unreadable)} couldn't be read (not downloaded yet, or damaged): sync again, then try once more.`
    );
  }
  if (c.failed) parts.push(`${pictures(c.failed)} couldn't be changed (see the messages above).`);
  return parts.join(" ");
}
