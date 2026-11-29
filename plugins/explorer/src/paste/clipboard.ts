// Reading "files copied in Finder / Explorer" from the OS clipboard. Pure parsers (tested)
// plus a reader over a minimal slice of Electron's clipboard API.

/** The bits of Electron's `clipboard` we use (typed here so we don't need the electron package). */
export interface ClipboardLike {
  availableFormats(): string[];
  read(format: string): string;
  readBuffer(format: string): Uint8Array;
}

/** file:///Users/me/a%20b.png → /Users/me/a b.png ; file:///C:/x → C:\x */
export function fileUrlToPath(url: string, windows: boolean): string | null {
  const m = /^file:\/\/([^/]*)(\/.*)$/.exec(url.trim());
  if (!m) return null;
  let p: string;
  try {
    p = decodeURIComponent(m[2]!);
  } catch {
    return null;
  }
  if (windows) {
    if (m[1]) return `\\\\${m[1]}${p.replace(/\//g, "\\")}`; // UNC share
    return p.replace(/^\/([A-Za-z]:)/, "$1").replace(/\//g, "\\");
  }
  return p;
}

/** text/uri-list or GNOME's "copy\nfile:///a\nfile:///b". */
export function parseUriList(text: string, windows = false): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && l.startsWith("file://"))
    .map((l) => fileUrlToPath(l, windows))
    .filter((p): p is string => !!p);
}

/** macOS NSFilenamesPboardType: a property list (XML) with one <string> per file. */
export function parseNSFilenames(plist: string): string[] {
  const out: string[] = [];
  for (const m of plist.matchAll(/<string>([\s\S]*?)<\/string>/g)) {
    const v = m[1]!
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, "&");
    if (v.startsWith("/")) out.push(v);
  }
  return out;
}

/** Windows FileNameW: one UTF-16LE path, NUL-terminated. */
export function parseFileNameW(buf: Uint8Array): string[] {
  const text = new TextDecoder("utf-16le").decode(buf).replace(/\0[\s\S]*$/, "");
  return text ? [text] : [];
}

/**
 * Windows CF_HDROP (DROPFILES struct): offset to the list (uint32) at byte 0, "wide" flag
 * at byte 16, then NUL-separated paths ending with a double NUL.
 */
export function parseDropFiles(buf: Uint8Array): string[] {
  if (buf.byteLength < 20) return [];
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const offset = view.getUint32(0, true);
  const wide = view.getUint32(16, true) !== 0;
  if (offset >= buf.byteLength) return [];
  const text = new TextDecoder(wide ? "utf-16le" : "latin1").decode(buf.subarray(offset));
  return text.split("\0").filter(Boolean);
}

/** Absolute paths of the files/folders on the clipboard (empty if it holds no files). */
export function readClipboardPaths(clip: ClipboardLike, platform: string): string[] {
  const formats = new Set(clip.availableFormats());
  const tryRead = (f: string): string => {
    try {
      return clip.read(f) ?? "";
    } catch {
      return "";
    }
  };
  const tryBuffer = (f: string): Uint8Array => {
    try {
      return clip.readBuffer(f) ?? new Uint8Array();
    } catch {
      return new Uint8Array();
    }
  };

  if (platform === "darwin") {
    const many = parseNSFilenames(tryRead("NSFilenamesPboardType"));
    if (many.length) return many;
    const one = tryRead("public.file-url");
    if (one) return parseUriList(one);
    return [];
  }
  if (platform === "win32") {
    const drop = parseDropFiles(tryBuffer("CF_HDROP"));
    if (drop.length) return drop;
    return parseFileNameW(tryBuffer("FileNameW"));
  }
  // Linux desktops
  for (const f of ["x-special/gnome-copied-files", "text/uri-list"]) {
    if (!formats.has(f) && formats.size > 0) continue;
    const paths = parseUriList(tryRead(f));
    if (paths.length) return paths;
  }
  return [];
}
