import { describe, expect, it } from "vitest";
import { parseInline, plainText } from "../src/inline";

describe("parseInline", () => {
  it("reads bold, italic and links", () => {
    expect(parseInline("**a** *b* [[Note|alias]] [x](https://e.com)")).toEqual([
      { k: "bold", c: [{ k: "text", s: "a" }] },
      { k: "text", s: " " },
      { k: "italic", c: [{ k: "text", s: "b" }] },
      { k: "text", s: " " },
      { k: "wikilink", target: "Note", label: "alias" },
      { k: "text", s: " " },
      { k: "link", href: "https://e.com", label: "x" }
    ]);
  });

  it("handles bold italic, nesting and headings in links", () => {
    expect(parseInline("***x***")).toEqual([{ k: "bold", c: [{ k: "italic", c: [{ k: "text", s: "x" }] }] }]);
    expect(parseInline("**see [[A#B]]**")).toEqual([
      {
        k: "bold",
        c: [
          { k: "text", s: "see " },
          { k: "wikilink", target: "A#B", label: "A > B" }
        ]
      }
    ]);
  });

  it("leaves snake_case, lone stars and escapes as text", () => {
    expect(plainText("my_var_name")).toBe("my_var_name");
    expect(plainText("2 * 3 * 4")).toBe("2 * 3 * 4");
    expect(plainText("\\*not italic\\*")).toBe("*not italic*");
  });

  it("finds bare URLs without trailing punctuation", () => {
    expect(parseInline("see https://a.com/x.")).toEqual([
      { k: "text", s: "see " },
      { k: "link", href: "https://a.com/x", label: "https://a.com/x" },
      { k: "text", s: "." }
    ]);
  });

  it("gives the reader's text", () => {
    expect(plainText("**Fix** [[Player controller|player]] jitter")).toBe("Fix player jitter");
  });
});
