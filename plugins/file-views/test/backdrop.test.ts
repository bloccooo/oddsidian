import { describe, expect, it } from "vitest";
import { backdropLabel, nextBackdrop, parseBackdrop } from "../src/backdrop-choice";

describe("backdrop", () => {
  it("cycles page colour → checkerboard → black → white → page colour", () => {
    expect(nextBackdrop("none")).toBe("checkers");
    expect(nextBackdrop("checkers")).toBe("black");
    expect(nextBackdrop("black")).toBe("white");
    expect(nextBackdrop("white")).toBe("none");
  });

  it("falls back to the page colour for anything unknown", () => {
    expect(parseBackdrop(null)).toBe("none");
    expect(parseBackdrop("purple")).toBe("none");
    expect(parseBackdrop("black")).toBe("black");
  });

  it("says what's shown and what a click does", () => {
    expect(backdropLabel("none")).toBe("Background: page colour (click for checkerboard)");
  });
});
