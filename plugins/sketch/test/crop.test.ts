import { describe, expect, it } from "vitest";
import { WHOLE, cropPixels, dragRect, rotateRect } from "../src/scan/crop";
import { createPixels } from "../src/scan/warp";

describe("cropping the finished scan", () => {
  it("drags sides and corners without leaving the picture", () => {
    expect(dragRect(WHOLE, "w", 0.25, 0.5)).toEqual({ x: 0.25, y: 0, width: 0.75, height: 1 });
    expect(dragRect(WHOLE, "se", -0.5, -0.25)).toEqual({ x: 0, y: 0, width: 0.5, height: 0.75 });
    expect(dragRect(WHOLE, "nw", -1, -1)).toEqual(WHOLE);
    expect(dragRect(WHOLE, "e", -5, 0).width).toBeCloseTo(0.08);
    expect(dragRect({ x: 0.5, y: 0, width: 0.5, height: 1 }, "move", 1, 1).x).toBe(0.5);
  });

  it("turns with the picture", () => {
    const left = { x: 0, y: 0, width: 0.25, height: 1 };
    expect(rotateRect(left)).toEqual({ x: 0, y: 0, width: 1, height: 0.25 });
  });

  it("keeps only the chosen pixels", () => {
    const p = createPixels(4, 2);
    p.data.forEach((_, i) => (p.data[i] = i));
    const out = cropPixels(p, { x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
    expect([out.width, out.height]).toEqual([2, 1]);
    expect(out.data[0]).toBe((1 * 4 + 2) * 4);
  });
});
