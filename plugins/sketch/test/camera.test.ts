import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoPicture, openCamera } from "../src/scan/camera";

function fakeStream(label: string) {
  const track = { label, stopped: false, stop: () => void (track.stopped = true), getSettings: () => ({}) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  return { stream, track };
}

/** A camera system answering each request with the next function. */
function media(...answers: (() => Promise<MediaStream>)[]) {
  const asked: unknown[] = [];
  return {
    asked,
    getUserMedia: (c?: MediaStreamConstraints) => {
      asked.push(c?.video);
      return answers[asked.length - 1]!();
    }
  };
}

const never = () => new Promise<MediaStream>(() => {});
const wanted = () => true;

describe("starting the camera", () => {
  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("asks for the best resolution first", async () => {
    const { stream } = fakeStream("FaceTime");
    const m = media(async () => stream);
    expect(await openCamera({ deviceId: "", media: m, wanted, show: async () => true })).toBe(stream);
    expect(m.asked[0]).toMatchObject({ width: { ideal: 4096 } });
  });

  it("asks for less when no picture comes, and switches the first try off", async () => {
    const first = fakeStream("FaceTime");
    const second = fakeStream("FaceTime");
    const m = media(
      async () => first.stream,
      async () => second.stream
    );
    const got = await openCamera({ deviceId: "", media: m, wanted, show: async (s) => s === second.stream });
    expect(got).toBe(second.stream);
    expect(first.track.stopped).toBe(true);
    expect(m.asked[1]).toBe(true);
  });

  it("names the camera that sends nothing", async () => {
    const m = media(
      async () => fakeStream("Phone").stream,
      async () => fakeStream("Phone").stream
    );
    const failed = openCamera({ deviceId: "x", media: m, wanted, show: async () => false });
    await expect(failed).rejects.toThrow("no picture from Phone");
    expect(m.asked).toHaveLength(2);
  });

  it("gives up on a camera that never starts, and switches it off if it does later", async () => {
    vi.useFakeTimers();
    const late = fakeStream("Slow");
    let arrive = (_: MediaStream) => {};
    const m = media(() => new Promise<MediaStream>((r) => (arrive = r)), never);
    const failed = openCamera({ deviceId: "", media: m, wanted, show: async () => true, limitMs: 100 });
    const check = expect(failed).rejects.toBeInstanceOf(NoPicture);
    await vi.advanceTimersByTimeAsync(250);
    await check;
    arrive(late.stream);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.track.stopped).toBe(true);
  });

  it("uses the default camera when the remembered one is gone", async () => {
    const gone = async () => {
      throw new DOMException("gone", "OverconstrainedError");
    };
    const { stream } = fakeStream("FaceTime");
    const m = media(gone, gone, async () => stream);
    expect(await openCamera({ deviceId: "x", media: m, wanted, show: async () => true })).toBe(stream);
  });

  it("stops at once when access is refused", async () => {
    const m = media(async () => {
      throw new DOMException("no", "NotAllowedError");
    });
    await expect(openCamera({ deviceId: "", media: m, wanted, show: async () => true })).rejects.toThrow("no");
    expect(m.asked).toHaveLength(1);
  });
});
