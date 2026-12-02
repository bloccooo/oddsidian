import { describe, expect, it } from "vitest";
import { detectIndent } from "../src/code/indent";
import { languageForExtension, parseExtensionList } from "../src/code/languages";
import {
  figmaEmbedUrl,
  figmaFileKey,
  figmaNodeId,
  isFigmaUrl,
  nameFromFigmaUrl,
  parseFigmaFile,
  safeFileName,
  serializeFigmaFile
} from "../src/figma/file";
import { folderBaseUrl, withBaseHref } from "../src/html/srcdoc";

describe("code languages", () => {
  it("maps extensions case-insensitively", () => {
    expect(languageForExtension("TS")).toBe("typescript");
    expect(languageForExtension("gd")).toBe("python");
    expect(languageForExtension("shader")).toBe("shader");
    expect(languageForExtension("txt")).toBeNull();
  });

  it("parses the extension list, dropping reserved types and duplicates", () => {
    expect(parseExtensionList(".ts, js\n md  TS png gd")).toEqual(["ts", "js", "gd"]);
  });
});

describe("indent detection", () => {
  it("detects tabs, 2 and 4 spaces", () => {
    expect(detectIndent("a\n\tb\n\tc")).toBe("\t");
    expect(detectIndent("a\n    b\n        c")).toBe("    ");
    expect(detectIndent("a\n  b\n    c\n  d")).toBe("  ");
    expect(detectIndent("no indent")).toBe("  ");
  });
});

describe("html runner", () => {
  it("builds a base URL from a resource path", () => {
    expect(folderBaseUrl("app://abc/Users/me/vault/Sketches?1700000")).toBe("app://abc/Users/me/vault/Sketches/");
    expect(folderBaseUrl("app://abc/vault/")).toBe("app://abc/vault/");
  });

  it("injects <base> into <head>, or at the top", () => {
    expect(withBaseHref('<html><head lang="en"><title>x</title>', "B/")).toBe(
      '<html><head lang="en"><base href="B/"><title>x</title>'
    );
    expect(withBaseHref("<canvas></canvas>", "B/")).toBe('<base href="B/"><canvas></canvas>');
    expect(withBaseHref('<head><base href="x/"></head>', "B/")).toBe('<head><base href="x/"></head>');
  });
});

describe("figma links", () => {
  const url = "https://www.figma.com/design/AbC123/Game-UI?node-id=12-34&t=x";

  it("recognises figma URLs", () => {
    expect(isFigmaUrl(url)).toBe(true);
    expect(isFigmaUrl("https://figma.com/file/k/x")).toBe(true);
    expect(isFigmaUrl("https://evil.com/figma.com")).toBe(false);
    expect(isFigmaUrl("http://www.figma.com/file/k")).toBe(false);
    expect(isFigmaUrl("not a url")).toBe(false);
  });

  it("extracts key, node and name", () => {
    expect(figmaFileKey(url)).toBe("AbC123");
    expect(figmaFileKey("https://www.figma.com/design/AbC/x/branch/Br9/y")).toBe("Br9");
    expect(figmaFileKey("https://www.figma.com/board/Fj1/Brainstorm")).toBe("Fj1");
    expect(figmaNodeId(url)).toBe("12:34");
    expect(figmaNodeId("https://www.figma.com/design/AbC123/x")).toBeNull();
    expect(nameFromFigmaUrl(url)).toBe("Game UI");
    expect(nameFromFigmaUrl("https://www.figma.com/design/AbC123")).toBe("Figma");
  });

  it("round-trips the file format and tolerates junk", () => {
    const link = { name: "Main menu", url };
    expect(parseFigmaFile(serializeFigmaFile(link))).toEqual(link);
    expect(parseFigmaFile("")).toEqual({ name: "", url: "" });
    expect(parseFigmaFile(url)).toEqual({ name: "", url });
    expect(parseFigmaFile("{oops")).toEqual({ name: "", url: "" });
    expect(parseFigmaFile('{"name": 3}')).toEqual({ name: "", url: "" });
  });

  it("builds the embed URL", () => {
    expect(figmaEmbedUrl(url)).toBe(`https://www.figma.com/embed?embed_host=oddsidian&url=${encodeURIComponent(url)}`);
    expect(figmaEmbedUrl("https://evil.com")).toBeNull();
  });

  it("makes safe file names", () => {
    expect(safeFileName('UI: "menu" / v2')).toBe("UI menu v2");
    expect(safeFileName("  ")).toBe("Figma");
  });
});
