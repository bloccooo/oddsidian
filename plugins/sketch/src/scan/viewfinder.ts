// What shows the live picture in the scan window: Obsidian's own camera, or the Mac helper app.
import { Platform } from "obsidian";
import { HelperFailed, SetupNeeded, listCameras, openCamera, showStream, stopCamera } from "./camera";
import { grabFrame } from "./canvas";
import { ffmpegName, missingSetup, startHelper } from "./mac-camera";
import { readPhoto } from "./photo";
import type { Pixels } from "./warp";

export interface Viewfinder {
  /** Shown while starting. */
  readonly starting: string;
  /**
   * Starts, or restarts with another camera. Resolves with the camera in use once there's a picture,
   * or null if stopped meanwhile. `lost` is told if the picture stops later.
   */
  start(deviceId: string, lost: (e: unknown) => void): Promise<string | null>;
  grab(): Promise<Pixels | null>;
  stop(): void;
}

/** On a Mac only the helper can get a picture: Obsidian itself has no camera permission there. */
export function createViewfinder(stage: HTMLElement): Viewfinder {
  return Platform.isMacOS ? helperViewfinder(stage) : browserViewfinder(stage);
}

function browserViewfinder(stage: HTMLElement): Viewfinder {
  const video = stage.createEl("video", { attr: { autoplay: "", playsinline: "" } });
  video.muted = true;
  let stream: MediaStream | null = null;
  let run = 0;
  const stop = () => {
    run++;
    stopCamera(stream);
    stream = null;
    video.srcObject = null;
  };

  return {
    starting: "Starting the camera…",
    async start(deviceId) {
      stop();
      const mine = run;
      const found = await openCamera({
        deviceId,
        wanted: () => mine === run,
        show: (s) => {
          stream = s;
          return showStream(video, s);
        }
      });
      if (!found || mine !== run) {
        stopCamera(found);
        return null;
      }
      return found.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId;
    },
    grab: async () => (video.videoWidth ? grabFrame(video) : null),
    stop
  };
}

function helperViewfinder(stage: HTMLElement): Viewfinder {
  const canvas = stage.createEl("canvas");
  let latest: Uint8Array | null = null;
  let stopHelper: (() => void) | null = null;
  let run = 0;
  let drawing = false;
  /** Settles a pending start() when stopped. */
  let abandon: (() => void) | null = null;

  const stop = () => {
    run++;
    stopHelper?.();
    stopHelper = null;
    latest = null;
    abandon?.();
    abandon = null;
  };
  const asFile = (jpeg: Uint8Array) => new File([new Uint8Array(jpeg)], "frame.jpg", { type: "image/jpeg" });
  const draw = async (jpeg: Uint8Array) => {
    // Skip pictures that arrive while the previous one is still being drawn.
    if (drawing) return;
    drawing = true;
    try {
      const bitmap = await createImageBitmap(asFile(jpeg));
      if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
      if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
      bitmap.close();
    } catch (e) {
      console.warn("[odd-sketch] frame", e);
    } finally {
      drawing = false;
    }
  };

  return {
    starting: "Starting the camera… If your Mac asks, allow “Odd Sketch Camera”.",
    async start(deviceId, lost) {
      stop();
      const mine = run;
      canvas.getContext("2d")!.clearRect(0, 0, canvas.width, canvas.height);
      // Checked on every try, so "Try again" works right after setting up.
      const missing = missingSetup();
      if (missing) throw new SetupNeeded(missing);
      const cameras = await listCameras();
      const label = cameras.find((c) => c.id === deviceId)?.name ?? "";
      if (mine !== run) return null;

      return new Promise((resolve, reject) => {
        abandon = () => resolve(null);
        let shown = false;
        void startHelper({
          camera: ffmpegName(label),
          onFrame: (jpeg) => {
            if (mine !== run) return;
            latest = jpeg;
            void draw(jpeg);
            if (shown) return;
            shown = true;
            abandon = null;
            resolve(label ? deviceId : "");
          },
          onFail: (log) => {
            if (mine !== run) return;
            console.warn("[odd-sketch] Odd Sketch Camera:\n" + log);
            latest = null;
            const problem = new HelperFailed();
            if (shown) lost(problem);
            else reject(problem);
          }
        }).then((stopIt) => {
          if (mine !== run) stopIt();
          else stopHelper = stopIt;
        }, reject);
      });
    },
    grab: async () => (latest ? readPhoto(asFile(latest)) : null),
    stop
  };
}
