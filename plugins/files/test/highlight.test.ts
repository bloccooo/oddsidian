import { describe, expect, it } from "vitest";
import { type LanguageId, languageForFile } from "../src/code/languages";
import { parserFor } from "../src/code/modes";
import { DocTokenizer, tokenClasses } from "../src/code/tokenize";

/** "text:class" pairs for every coloured token of a snippet. */
function colours(id: LanguageId, doc: string): string[] {
  const lines = doc.split("\n");
  const tok = new DocTokenizer(parserFor(id));
  return tok
    .lines((i) => lines[i]!, 0, lines.length - 1)
    .flatMap(({ line, tokens }) => tokens.map((t) => `${lines[line]!.slice(t.from, t.to)}:${tokenClasses(t.style)}`));
}

const has = (list: string[], text: string, cls: string) =>
  expect(
    list.some((c) => c.startsWith(`${text}:`) && c.includes(`odd-tok-${cls}`)),
    `${text} → ${cls} in ${list}`
  ).toBe(true);

describe("syntax colours", () => {
  it.each<[LanguageId, string, [string, string][]]>([
    [
      "javascript",
      'const x = "hi"; // note',
      [
        ["const", "keyword"],
        ['"hi"', "string"],
        ["// note", "comment"]
      ]
    ],
    [
      "typescript",
      "function f(a: number) { return 1 }",
      [
        ["function", "keyword"],
        ["1", "number"]
      ]
    ],
    [
      "python",
      "def f():\n    return 'x'  # c",
      [
        ["def", "keyword"],
        ["'x'", "string"],
        ["# c", "comment"]
      ]
    ],
    [
      "json",
      '{"a": true, "b": 2}',
      [
        ["true", "atom"],
        ["2", "number"]
      ]
    ],
    ["xml", '<a href="x">t</a>', [['"x"', "string"]]],
    ["html", "<div class='x'></div>", [["'x'", "string"]]],
    ["css", "body { color: red; } /* c */", [["/* c */", "comment"]]],
    ["yaml", "key: 'value' # c", [["# c", "comment"]]],
    ["csharp", "public class A { int x = 3; }", [["public", "keyword"]]],
    ["shader", "uniform vec4 c; // x", [["// x", "comment"]]],
    [
      "csv",
      'name,hp\n"Slime, big",10',
      [
        ["name", "column0"],
        ["hp", "column1"],
        ['"Slime, big"', "column0"],
        ["10", "column1"]
      ]
    ]
  ])("%s", (id, doc, expected) => {
    const list = colours(id, doc);
    for (const [text, cls] of expected) has(list, text, cls);
  });

  it("carries state across lines (block comments)", () => {
    const list = colours("javascript", "/* a\nb */ let y");
    has(list, "b */", "comment");
    has(list, "let", "keyword");
  });

  it("re-tokenizes correctly after an edit", () => {
    let lines = Array.from({ length: 60 }, (_, i) => `let v${i} = ${i};`);
    const tok = new DocTokenizer(parserFor("javascript"));
    tok.lines((i) => lines[i]!, 0, 59);
    lines = [...lines.slice(0, 30), "/*", ...lines.slice(31)];
    tok.invalidateFrom(30);
    const after = tok.lines((i) => lines[i]!, 45, 45)[0]!.tokens;
    expect(after.map((t) => t.style)).toEqual(["comment"]);
  });

  it("detects dot-files and names", () => {
    expect(languageForFile(".gitignore", "")).toBe("ini");
    expect(languageForFile("Dockerfile", "")).toBe("dockerfile");
    expect(languageForFile(".eslintrc.json", "json")).toBe("json");
    expect(languageForFile("app.ts", "ts")).toBe("typescript");
    expect(languageForFile("LICENSE", "")).toBeNull();
  });

  it("makes classes", () => {
    expect(tokenClasses("variableName.special string")).toBe("odd-tok-variableName odd-tok-string");
  });
});
