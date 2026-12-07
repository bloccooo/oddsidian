// The webcam: getting a picture out of it, and plain-language errors.
// A camera can start without ever sending a picture (or never finish starting), with no error at
// all, so every step has a time limit and there's a second, undemanding try.

/** Without asking, browsers give 640 × 480: "ideal" gets the camera's best up to this. */
const BEST = { width: { ideal: 4096 }, height: { ideal: 2160 } };
const START_LIMIT_MS = 7000;

export class NoPicture extends Error {
  constructor(readonly camera: string) {
    super(`no picture from ${camera || "the camera"}`);
  }
}

/** The Mac helper app gave no picture. */
export class HelperFailed extends Error {
  constructor() {
    super("no picture from Odd Sketch Camera");
  }
}

/** Something is missing on this Mac before the camera can be used. */
export class SetupNeeded extends Error {
  constructor(readonly missing: "helper" | "update" | "ffmpeg") {
    super(`camera setup needed: ${missing}`);
  }
}

const SETUP = {
  helper: "Odd Sketch Camera isn't set up on this Mac. The camera needs it.",
  update: "Odd Sketch Camera on this Mac is out of date.",
  ffmpeg: "Odd Sketch Camera needs ffmpeg, which isn't installed on this Mac."
};

export interface CameraOptions {
  /** "" = the computer's default camera. */
  deviceId: string;
  /** Shows the stream; false if no picture arrived. */
  show: (stream: MediaStream) => Promise<boolean>;
  /** False once the window moved on: whatever starts late is switched off. */
  wanted: () => boolean;
  media?: Pick<MediaDevices, "getUserMedia">;
  limitMs?: number;
}

/** A running camera with a picture, or null if no longer wanted. Throws when none can be had. */
export async function openCamera(options: CameraOptions): Promise<MediaStream | null> {
  const { deviceId, show, wanted, media = navigator.mediaDevices, limitMs = START_LIMIT_MS } = options;
  const chosen = deviceId ? { deviceId: { exact: deviceId } } : {};
  const attempts: (MediaTrackConstraints | true)[] = [{ ...BEST, ...chosen }, deviceId ? chosen : true];
  // The remembered camera may be unplugged: the default one is the last resort.
  if (deviceId) attempts.push(true);

  let problem: unknown = new NoPicture("");
  for (const video of attempts) {
    if (!wanted()) return null;
    // Only fall back to another camera when the chosen one isn't there.
    if (deviceId && video === true && !isMissing(problem)) break;
    let stream: MediaStream;
    try {
      stream = await within(media.getUserMedia({ video }), limitMs);
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotAllowedError") throw e;
      console.warn("[odd-sketch] camera didn't start", video, e);
      problem = e;
      continue;
    }
    if (!wanted()) {
      stopCamera(stream);
      return null;
    }
    const track = stream.getVideoTracks()[0];
    console.info("[odd-sketch] camera started:", track?.label, track?.getSettings());
    if (await show(stream)) return stream;
    stopCamera(stream);
    problem = new NoPicture(track?.label ?? "");
    console.warn("[odd-sketch]", problem);
  }
  if (!wanted()) return null;
  throw problem;
}

const isMissing = (e: unknown) =>
  e instanceof DOMException && (e.name === "OverconstrainedError" || e.name === "NotFoundError");

/** The stream, unless it takes too long (then it's switched off when it does arrive). */
function within(starting: Promise<MediaStream>, ms: number): Promise<MediaStream> {
  return new Promise((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new NoPicture(""));
    }, ms);
    starting.then(
      (stream) => {
        clearTimeout(timer);
        if (late) stopCamera(stream);
        else resolve(stream);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

/** Plays the stream in the video element; false if no picture shows up in time. */
export function showStream(video: HTMLVideoElement, stream: MediaStream, ms = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      window.clearTimeout(timer);
      video.removeEventListener("loadeddata", loaded);
      resolve(ok);
    };
    const loaded = () => done(video.videoWidth > 0);
    const timer = window.setTimeout(() => done(video.videoWidth > 0), ms);
    video.addEventListener("loadeddata", loaded);
    video.srcObject = stream;
    // play() can stay pending for ever without frames: don't wait for it.
    video.play().catch((e: unknown) => console.warn("[odd-sketch] video", e));
  });
}

export function stopCamera(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

export async function listCameras(): Promise<{ id: string; name: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === "videoinput" && d.deviceId)
    .map((d, i) => ({ id: d.deviceId, name: d.label || `Camera ${i + 1}` }));
}

export function cameraProblem(e: unknown): string {
  if (e instanceof SetupNeeded) return `${SETUP[e.missing]} Follow the setup guide, or use a file.`;
  if (e instanceof HelperFailed) {
    return "No picture from the camera. Check that “Odd Sketch Camera” is allowed in System Settings → Privacy & Security → Camera, pick another camera, or use a file.";
  }
  if (e instanceof NoPicture) {
    const from = e.camera ? ` from “${e.camera}”` : " from the camera";
    return `No picture${from}. Pick another camera below, or close other apps using it and try again.`;
  }
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") {
    return "Obsidian isn't allowed to use the camera. On a Mac: System Settings → Privacy & Security → Camera.";
  }
  if (name === "NotFoundError") return "No camera found. Plug one in and try again.";
  if (name === "NotReadableError") return "The camera is busy. Close other apps using it and try again.";
  return "The camera couldn't start. Try again, or pick another camera.";
}
