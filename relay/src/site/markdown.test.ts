import { describe, expect, it } from "vitest";
import { extractSection, frontmatterIcon, headingSlug, type NoteContext, noteEmbeds, renderNote } from "./markdown";

const files = new Set(["Notes/A.md", "Notes/B.md", "img/pic.png", "Doc.pdf", "Design.figma"]);
const ctx: NoteContext = {
  linkTo: (t) => (t === "A" || t === "Notes/A.md" ? "Notes/A.md" : null),
  embed: (t) => {
    const map: Record<string, string> = {
      "pic.png": "img/pic.png",
      Doc: "Doc.pdf",
      "Doc.pdf": "Doc.pdf",
      B: "Notes/B.md",
      "Design.figma": "Design.figma"
    };
    return map[t] && files.has(map[t]) ? map[t] : null;
  },
  pageUrl: (p) => `/s/${p}`,
  rawUrl: (p) => `/s/${p}?raw=1`,
  readText: (p) =>
    p === "Notes/B.md"
      ? "# One\nfirst\n## Two\nsecond ![[B]]\n# Three\nthird"
      : p === "Design.figma"
        ? JSON.stringify({ name: "Board", url: "https://www.figma.com/file/x" })
        : null
};
const r = (src: string) => renderNote(src, "Notes/Here.md", ctx);

describe("renderNote", () => {
  it("links only to allowed pages, plain text otherwise", () => {
    expect(r("[[A]] [[Nope|shown]] [[#Local Head]]")).toBe(
      '<p><a class="internal-link" href="/s/Notes/A.md">A</a> <span class="dead-link">shown</span> ' +
        '<a class="internal-link" href="#local-head">Local Head</a></p>\n'
    );
  });

  it("keeps raw HTML as text", () => {
    expect(r("<script>alert(1)</script>")).toContain("&lt;script&gt;");
    expect(r("[x](javascript:alert(1))")).not.toContain('href="javascript');
  });

  it("embeds pictures, PDFs, Figma cards and notes; leaves out the rest", () => {
    expect(r("![[pic.png|120]]")).toBe(
      '<img class="embed-image" src="/s/img/pic.png?raw=1" alt="pic.png" loading="lazy" width="120">'
    );
    expect(r("![[Doc]]")).toContain('<iframe class="embed-pdf" src="/s/Doc.pdf?raw=1"');
    expect(r("![[Design.figma]]")).toContain('href="https://www.figma.com/file/x"');
    expect(r("![[Secret.png]]")).toBe("");
    const note = r("![[B#Two]]");
    expect(note).toContain("second");
    expect(note).not.toContain("first");
    expect(note).not.toContain("third");
  });

  it("stops embed loops", () => {
    const html = r("![[B]]");
    expect(html.match(/embed-note"/g)?.length).toBe(1);
  });

  it("drops properties and comment markers", () => {
    expect(r("---\ntitle: x\n---\nHello [💬k3f9a1] world")).toBe("<p>Hello world</p>\n");
  });

  it("renders callouts, colours, tasks, footnotes, heading ids", () => {
    expect(r("> [!tip] Nice\n> body")).toContain(
      '<div class="callout callout-tip"><div class="callout-title">Nice</div>'
    );
    expect(r("> [!note]")).toContain('<div class="callout-title">Note</div>');
    expect(r("==red:a== ==b==")).toBe('<p><mark class="odd-mark odd-mark-red">a</mark> <mark>b</mark></p>\n');
    expect(r("- [ ] a")).toContain('<li class="task-list-item"><input type="checkbox" disabled> a</li>');
    expect(r("x[^1]\n\n[^1]: note")).toContain('class="footnotes"');
    expect(r("# Hi there\n# Hi there")).toContain('<h1 id="hi-there-1">');
  });

  it("renders gallery blocks with the context's pictures", () => {
    const g = renderNote("```gallery\nimg\nsize: 100\n```", "Here.md", {
      ...ctx,
      galleryImages: () => ["img/pic.png"]
    });
    expect(g).toContain('style="--gallery-size:100px"');
    expect(g).toContain('src="/s/img/pic.png?raw=1"');
  });
});

describe("note helpers", () => {
  it("finds embeds without rendering", () => {
    const src =
      "![[a.png]] ![x](b%20c.png) ![y](https://x.com/z.png)\n```\n![[code.png]]\n```\n```gallery\nArt\n[[d.png]]\nsize: 3\n```";
    expect(noteEmbeds(src)).toEqual({
      embeds: ["a.png", "b c.png"],
      gallery: [
        { target: "Art", subfolders: false },
        { target: "d.png", subfolders: false }
      ]
    });
  });

  it("only counts embeds the page actually shows", () => {
    const src = [
      "`![[inline.png]]`",
      "",
      "    ![[indented.png]]",
      "",
      "```",
      "~~~",
      "![[fenced.png]]",
      "```",
      "",
      "> ![[quoted.png]]",
      "",
      "- ![](list%20item.png)",
      "",
      "```gallery",
      "Photos",
      "subfolders: yes",
      "```"
    ].join("\n");
    expect(noteEmbeds(src)).toEqual({
      embeds: ["quoted.png", "list item.png"],
      gallery: [{ target: "Photos", subfolders: true }]
    });
  });

  it("extracts sections and icons", () => {
    expect(extractSection("# A\n1\n## B\n2\n# C\n3", "B")).toBe("## B\n2");
    expect(extractSection("# A", "Z")).toBeNull();
    expect(frontmatterIcon("---\nicon: 🚀\n---\nx")).toBe("🚀");
    expect(headingSlug("  Hello, World! ")).toBe("hello-world");
  });
});
