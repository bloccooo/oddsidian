import { describe, expect, it } from "vitest";
import { pointOnPicture, rotateStrokes } from "../src/scan/eraser";
import { applyLevels } from "../src/scan/levels";
import { createPixels, startQuad } from "../src/scan/warp";

describe("the white brush", () => {
  it("turns with the picture, and four turns bring it back", () => {
    let strokes = [{ size: 0.1, points: [[0.25, 0] as [number, number]] }];
    strokes = rotateStrokes(strokes);
    expect(strokes[0]!.points[0]).toEqual([1, 0.25]);
    for (let i = 0; i < 3; i++) strokes = rotateStrokes(strokes);
    expect(strokes[0]!.points[0]).toEqual([0.25, 0]);
  });

  it("finds the spot on a picture centred with margins", () => {
    const box = { left: 10, top: 0, width: 400, height: 100 };
    const picture = { width: 200, height: 100 };
    expect(pointOnPicture([110, 0], box, picture).at).toEqual([0, 0]);
    expect(pointOnPicture([310, 100], box, picture).at).toEqual([1, 1]);
  });
});

describe("refining a scan", () => {
  it("can make it black and white", () => {
    const p = createPixels(1, 1);
    p.data.set([200, 40, 40, 255]);
    const [r, g, b] = applyLevels(p, { black: 0, white: 255, mid: 0.5 }, true).data;
    expect(r).toBe(g);
    expect(g).toBe(b);
  });

  it("starts with the corners around the whole photo", () => {
    expect(startQuad(40, 30)).toEqual([
      [0, 0],
      [40, 0],
      [40, 30],
      [0, 30]
    ]);
  });
});
