import { describe, expect, it } from "vitest";
import { folderOf, joinPath } from "./paths";

describe("paths", () => {
  it("joins paths and refuses to leave the vault", () => {
    expect(joinPath("Art/Props", "../Shared/./x.png")).toBe("Art/Shared/x.png");
    expect(joinPath("", "x.png")).toBe("x.png");
    expect(joinPath("/", "x.png")).toBe("x.png");
    expect(joinPath("Art", "../../x.png")).toBeNull();
  });

  it("finds the folder of a path", () => {
    expect(folderOf("Art/Props/x.png")).toBe("Art/Props");
    expect(folderOf("x.png")).toBe("");
  });
});
