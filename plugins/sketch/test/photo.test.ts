import { describe, expect, it } from "vitest";
import { NoPicture, SetupNeeded, cameraProblem } from "../src/scan/camera";
import { pictureIn } from "../src/scan/photo";

describe("scanning from a photo", () => {
  it("picks the picture among the files, HEIC included even without a type", () => {
    const text = { name: "a.txt", type: "text/plain" };
    const heic = { name: "IMG_1.HEIC", type: "" };
    expect(pictureIn([text, heic])).toBe(heic);
    expect(pictureIn([text])).toBeNull();
    expect(pictureIn(undefined)).toBeNull();
  });

  it("says what is missing on a Mac", () => {
    expect(cameraProblem(new SetupNeeded("helper"))).toContain("Odd Sketch Camera isn't set up");
    expect(cameraProblem(new SetupNeeded("ffmpeg"))).toContain("ffmpeg");
    expect(cameraProblem(new NoPicture("Webcam"))).toContain("Webcam");
  });
});
