import { describe, expect, it } from "vitest";
import { PlainError, ViewerStartError, describeProblem, isLfsPointer, startLibrary } from "../src/problems";

describe("problems", () => {
  it("spots Git LFS placeholders as text or bytes", () => {
    const pointer = "version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n";
    expect(isLfsPointer(pointer)).toBe(true);
    expect(isLfsPointer(new TextEncoder().encode(pointer).buffer)).toBe(true);
    expect(isLfsPointer("a,b\n1,2\n")).toBe(false);
    expect(isLfsPointer(new ArrayBuffer(2048))).toBe(false);
  });

  it("blames the viewer, not the file, when a library can't start", () => {
    const failing = () => {
      throw new SyntaxError("Unexpected token");
    };
    let caught: unknown;
    try {
      startLibrary(failing, "3D viewer");
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ViewerStartError);
    expect(describeProblem(caught, "damaged")).toEqual({
      text: "The 3D viewer couldn't start. Restart Obsidian, or reinstall Odd Files in Odd Manager.",
      detail: "Unexpected token"
    });
    expect(startLibrary(() => 42, "x")).toBe(42);
  });

  it("shows plain errors as they are, others as the fallback with the reason underneath", () => {
    expect(describeProblem(new PlainError("Sync again."), "damaged")).toEqual({ text: "Sync again.", detail: null });
    expect(describeProblem(new Error("Bad zip"), "This file looks damaged.")).toEqual({
      text: "This file looks damaged.",
      detail: "Bad zip"
    });
  });
});
