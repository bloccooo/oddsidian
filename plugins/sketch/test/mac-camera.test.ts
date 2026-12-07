import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JpegSplitter } from "../src/scan/frames";
import { HELPER_VERSION, ffmpegName, missingSetup } from "../src/scan/mac-camera";

describe("the Mac camera helper", () => {
  it("cuts the stream into pictures, wherever the pieces break", () => {
    const one = [0xff, 0xd8, 1, 2, 0xff, 0xd9];
    const two = [0xff, 0xd8, 3, 0xff, 0xd9];
    const stream = [...one, ...two];
    for (let cut = 0; cut <= stream.length; cut++) {
      const splitter = new JpegSplitter();
      const out = [
        ...splitter.push(Buffer.from(stream.slice(0, cut))),
        ...splitter.push(Buffer.from(stream.slice(cut)))
      ];
      expect(out.map((f) => [...f])).toEqual([one, two]);
    }
  });

  it("names cameras the way ffmpeg does", () => {
    expect(ffmpegName("FaceTime HD Camera (3A71:F4B5)")).toBe("FaceTime HD Camera");
    expect(ffmpegName("Phone Camera")).toBe("Phone Camera");
    expect(ffmpegName("")).toBe("default");
  });

  it("notices a Mac without the helper", () => {
    expect(missingSetup("/nowhere/Odd Sketch Camera.app")).toBe("helper");
  });

  it("expects the version the build script writes", () => {
    const script = readFileSync(new URL("../helper/build.sh", import.meta.url), "utf8");
    expect(script).toContain(`<key>CFBundleVersion</key><string>${HELPER_VERSION}</string>`);
  });
});
