import { describe, expect, it } from "vitest";
import { NoPicture, cameraProblem } from "../src/scan/camera";
import { pictureIn } from "../src/scan/photo";

describe("scanning from a photo", () => {
  it("picks the picture among the files, HEIC included even without a type", () => {
    const text = { name: "a.txt", type: "text/plain" };
    const heic = { name: "IMG_1.HEIC", type: "" };
    expect(pictureIn([text, heic])).toBe(heic);
    expect(pictureIn([text])).toBeNull();
    expect(pictureIn(undefined)).toBeNull();
  });

  it("points Mac users to a photo when the camera sends nothing", () => {
    expect(cameraProblem(new NoPicture("FaceTime"), true)).toContain("Choose a photo");
    expect(cameraProblem(new NoPicture("Webcam"))).toContain("Webcam");
  });
});
