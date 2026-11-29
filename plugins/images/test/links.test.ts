import { describe, expect, it } from "vitest";
import { findImageLinks, linkAt, withWidth } from "../src/resize/links";

describe("findImageLinks", () => {
  it("finds wiki embeds of pictures and markdown pictures, in order", () => {
    const text = "a ![[x.png]] b ![[Note]] ![alt](y.jpg) `![[code.png]]` ![[z.webp|200]]";
    expect(findImageLinks(text).map((l) => l.text)).toEqual(["![[x.png]]", "![alt](y.jpg)", "![[z.webp|200]]"]);
  });

  it("gives offsets into the text", () => {
    const text = "see ![[a.png]]";
    const [l] = findImageLinks(text);
    expect(text.slice(l!.from, l!.to)).toBe("![[a.png]]");
  });

  it("ignores non-image wiki embeds and plain links", () => {
    expect(findImageLinks("![[doc.pdf]] [[a.png]] [x](a.png)")).toEqual([]);
  });
});

describe("withWidth", () => {
  it.each([
    ["![[a.png]]", "![[a.png|400]]"],
    ["![[a.png|200]]", "![[a.png|400]]"],
    ["![[a.png|200x100]]", "![[a.png|400]]"],
    ["![[a.png|My caption]]", "![[a.png|My caption|400]]"],
    ["![[a.png|My caption|120]]", "![[a.png|My caption|400]]"],
    ["![](a.png)", "![400](a.png)"],
    ["![200](a.png)", "![400](a.png)"],
    ["![Logo](a.png)", "![Logo|400](a.png)"],
    ["![Logo|200x80](a%20b.png)", "![Logo|400](a%20b.png)"],
    ["![](https://x.org/a.png?w=1)", "![400](https://x.org/a.png?w=1)"]
  ])("%s → %s", (input, out) => {
    expect(withWidth(input, 400)).toBe(out);
  });

  it("rounds", () => expect(withWidth("![[a.png]]", 399.6)).toBe("![[a.png|400]]"));
});

describe("linkAt", () => {
  const links = findImageLinks("![[a.png]] and ![[b.png]]");
  it("picks the link covering the offset", () => expect(linkAt(links, 16)?.text).toBe("![[b.png]]"));
  it("falls back to the nearest start", () => expect(linkAt(links, 12)?.text).toBe("![[b.png]]"));
  it("handles no links", () => expect(linkAt([], 3)).toBeNull());
});
