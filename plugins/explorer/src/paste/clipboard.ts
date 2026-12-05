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

// Writing "files copied" to the OS clipboard, in the formats the readers above (and the
// system's file manager) understand.

/** The format name and bytes to put on the clipboard for these files, per platform. */
export interface ClipboardFiles {
  format: string;
  data: Uint8Array;
}

/** /Users/me/a b.png → file:///Users/me/a%20b.png ; C:\x y → file:///C:/x%20y */
export function pathToFileUrl(p: string, windows: boolean): string {
  let s = windows ? p.replace(/\\/g, "/") : p;
  if (windows && /^\/\/[^/]/.test(s)) {
    // UNC share: \\server\share\x → file://server/share/x
    const [, host, rest] = /^\/\/([^/]+)(.*)$/.exec(s)!;
    return `file://${host}${encodePath(rest!)}`;
  }
  if (!s.startsWith("/")) s = `/${s}`;
  return `file://${encodePath(s)}`;
}

function encodePath(p: string): string {
  return p
    .split("/")
    .map((part) => (/^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)))
    .join("/");
}

/** macOS NSFilenamesPboardType property list (read by Finder and `parseNSFilenames`). */
export function nsFilenamesPlist(paths: string[]): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0">\n<array>\n' +
    paths.map((p) => `\t<string>${esc(p)}</string>\n`).join("") +
    "</array>\n</plist>\n"
  );
}

/** Windows FileNameW: one UTF-16LE path, NUL-terminated. */
export function fileNameW(p: string): Uint8Array {
  const out = new Uint8Array((p.length + 1) * 2);
  for (let i = 0; i < p.length; i++) {
    const c = p.charCodeAt(i);
    out[i * 2] = c & 0xff;
    out[i * 2 + 1] = c >> 8;
  }
  return out;
}

/**
 * What to write for these files, or null when the platform has no simple format for them
 * (Windows can only hold one path this way).
 */
export function clipboardFiles(paths: string[], platform: string): ClipboardFiles | null {
  if (paths.length === 0) return null;
  const utf8 = (s: string) => new TextEncoder().encode(s);
  if (platform === "darwin") return { format: "NSFilenamesPboardType", data: utf8(nsFilenamesPlist(paths)) };
  if (platform === "win32") return paths.length === 1 ? { format: "FileNameW", data: fileNameW(paths[0]!) } : null;
  // Linux desktops (GNOME and most others read this)
  const urls = paths.map((p) => pathToFileUrl(p, false));
  return { format: "x-special/gnome-copied-files", data: utf8(["copy", ...urls].join("\n")) };
}
