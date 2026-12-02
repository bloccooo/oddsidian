import type { Person } from "@oddsidian/shared";
import { describe, expect, it } from "vitest";
import { commitAuthor, messageAuthor } from "../src/authors";

const ada: Person = { id: "ada-k3f9", name: "Ada", initial: "", color: "#0090ff", email: "Ada@X.io", github: "adak" };
const sam: Person = { id: "sam-0a1b", name: "Sam Lee", initial: "", color: "#e5484d", email: "", github: "" };

describe("authors", () => {
  it("matches commits to profiles by email, no-reply account, then name", () => {
    expect(commitAuthor([ada, sam], "ada@x.io", "whatever")).toBe("ada-k3f9");
    expect(commitAuthor([ada, sam], "123+adak@users.noreply.github.com", "A")).toBe("ada-k3f9");
    expect(commitAuthor([ada, sam], "sam@home.net", "sam lee")).toBe("sam-0a1b");
    expect(commitAuthor([ada, sam], "Zed@x.io", "Zed")).toBe("email:zed@x.io");
    expect(commitAuthor([], "", "Zed")).toBe("name:Zed");
  });

  it("matches comment authors by profile id, then name", () => {
    expect(messageAuthor([ada], { author: "Whoever", authorId: "ada-k3f9" })).toBe("ada-k3f9");
    expect(messageAuthor([ada], { author: "ada" })).toBe("ada-k3f9");
    expect(messageAuthor([ada], { author: "Zed" })).toBe("name:Zed");
  });
});
