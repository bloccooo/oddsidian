// The Mac camera through "Odd Sketch Camera.app" (helper/build.sh). Obsidian for Mac has no camera
// permission; the helper is opened as its own app, so it gets one, and streams the picture into a
// named pipe that we read.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { JpegSplitter } from "./frames";

/** Must match CFBundleVersion in helper/build.sh. */
export const HELPER_VERSION = "2";

const helperPath = () => path.join(homedir(), "Applications", "Odd Sketch Camera.app");

export function helperState(app = helperPath()): "ready" | "old" | "missing" {
  try {
    const plist = readFileSync(path.join(app, "Contents", "Info.plist"), "utf8");
    return plist.includes(`<key>CFBundleVersion</key><string>${HELPER_VERSION}</string>`) ? "ready" : "old";
  } catch {
    return "missing";
  }
}

/** Where the helper looks for ffmpeg (same list as in helper/build.sh). */
const FFMPEG = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"];

/** What's still missing before the helper can run, or null. */
export function missingSetup(app?: string, ffmpeg = FFMPEG): "helper" | "update" | "ffmpeg" | null {
  const state = helperState(app);
  if (state !== "ready") return state === "old" ? "update" : "helper";
  return ffmpeg.some((f) => existsSync(f)) ? null : "ffmpeg";
}

/** The camera's name as ffmpeg knows it: without the "(05ac:8514)" Obsidian adds. */
export const ffmpegName = (label: string) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "") || "default";

export interface HelperOptions {
  /** A name from `ffmpegName`. */
  camera: string;
  onFrame: (jpeg: Uint8Array) => void;
  /** No picture came, or it stopped coming. */
  onFail: (log: string) => void;
  launch?: (pipe: string, log: string, camera: string) => ChildProcess;
  /** Generous: the first time, the Mac asks for permission and waits for the answer. */
  firstFrameMs?: number;
}

const openApp = (pipe: string, log: string, camera: string) =>
  spawn("/usr/bin/open", ["-n", "-W", helperPath(), "--args", pipe, log, camera], { stdio: "ignore" });

/** Starts the helper; the returned function stops it (and with it the camera). */
export async function startHelper(options: HelperOptions): Promise<() => void> {
  const { camera, onFrame, onFail, launch = openApp, firstFrameMs = 60_000 } = options;
  const folder = await mkdtemp(path.join(tmpdir(), "odd-sketch-camera-"));
  const pipe = path.join(folder, "picture");
  const log = path.join(folder, "log.txt");
  await promisify(execFile)("/usr/bin/mkfifo", [pipe]);

  // Opening a pipe blocks until someone writes: `cat` does the waiting, and can be killed.
  const reader = spawn("/bin/cat", [pipe], { stdio: ["ignore", "pipe", "ignore"] });
  const app = launch(pipe, log, camera);
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    reader.kill();
    // The helper watches the pipe and quits when it's gone.
    void rm(folder, { recursive: true, force: true });
  };
  const fail = async () => {
    if (stopped) return;
    const text = await readFile(log, "utf8").catch(() => "");
    if (stopped) return;
    stop();
    onFail(text);
  };
  const timer = setTimeout(() => void fail(), firstFrameMs);

  const frames = new JpegSplitter();
  reader.stdout!.on("data", (chunk: Uint8Array) => {
    // Only the newest matters.
    const frame = frames.push(chunk).at(-1);
    if (!frame || stopped) return;
    clearTimeout(timer);
    onFrame(frame);
  });
  app.on("error", () => void fail());
  // Give the last pictures a moment to arrive before calling it a failure.
  app.on("exit", () => setTimeout(() => void fail(), 500));
  return stop;
}
