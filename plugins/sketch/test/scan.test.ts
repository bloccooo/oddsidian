import { describe, expect, it } from "vitest";
import { applyLevels, autoLevels, lookup, removeShadows } from "../src/scan/levels";
import { type Pixels, type Quad, apply, createPixels, homography, outputSize, rotate, warp } from "../src/scan/warp";

function picture(width: number, height: number, grey: (x: number, y: number) => number): Pixels {
  const p = createPixels(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = grey(x, y);
      p.data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return p;
}
const at = (p: Pixels, x: number, y: number) => p.data[(y * p.width + x) * 4]!;

describe("straightening", () => {
  const quad: Quad = [
    [20, 10],
    [90, 20],
    [100, 80],
    [10, 70]
  ];

  it("maps the rectangle's corners onto the chosen ones", () => {
    const m = homography(50, 40, quad)!;
    const corners = [apply(m, 0, 0), apply(m, 50, 0), apply(m, 50, 40), apply(m, 0, 40)];
    corners.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(quad[i]![0]);
      expect(y).toBeCloseTo(quad[i]![1]);
    });
  });

  it("cuts out the area inside the corners", () => {
    const photo = picture(40, 40, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 20 ? 200 : 0));
    const out = warp(photo, [
      [10, 10],
      [30, 10],
      [30, 20],
      [10, 20]
    ]);
    expect([out.width, out.height]).toEqual([20, 10]);
    expect(at(out, 0, 0)).toBe(200);
    expect(at(out, 19, 9)).toBe(200);
  });

  it("caps the size, keeping the shape", () => {
    const big: Quad = [
      [0, 0],
      [4000, 0],
      [4000, 2000],
      [0, 2000]
    ];
    expect(outputSize(big, 2000)).toEqual({ width: 2000, height: 1000 });
  });

  it("turns a quarter clockwise", () => {
    const p = picture(3, 2, (x, y) => y * 3 + x);
    const r = rotate(p);
    expect([r.width, r.height]).toEqual([2, 3]);
    expect([at(r, 0, 0), at(r, 1, 0), at(r, 0, 2), at(r, 1, 2)]).toEqual([3, 0, 5, 2]);
  });
});

describe("levels", () => {
  it("stretches between black and white, with a movable midpoint", () => {
    const straight = lookup({ black: 50, white: 200, mid: 0.5 });
    expect([straight[0], straight[50], straight[125], straight[200], straight[255]]).toEqual([0, 0, 128, 255, 255]);
    expect(lookup({ black: 0, white: 255, mid: 0.3 })[128]!).toBeGreaterThan(160);
    expect(lookup({ black: 0, white: 255, mid: 0.7 })[128]!).toBeLessThan(96);
  });

  it("guesses levels that clean the paper and keep the ink", () => {
    const page = picture(100, 100, (x, y) => (y % 20 === 0 ? 40 : 190 + ((x + y) % 5)));
    const out = applyLevels(page, autoLevels(page));
    expect(at(out, 5, 5)).toBe(255);
    expect(at(out, 5, 20)).toBe(0);
  });

  it("evens out a shadow", () => {
    // Paper fading from 220 down to 110, with a thin dark line across it.
    const page = picture(400, 200, (x, y) => {
      const paper = 220 - Math.round((x / 400) * 110);
      return y === 100 ? Math.round(paper * 0.2) : paper;
    });
    const out = removeShadows(page);
    expect(Math.abs(at(out, 20, 30) - at(out, 380, 30))).toBeLessThan(20);
    expect(at(out, 380, 30)).toBeGreaterThan(215);
    expect(at(out, 200, 100)).toBeLessThan(80);
  });
});
