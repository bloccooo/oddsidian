// The webcam: starting it at its best resolution, switching, and plain-language errors.

export async function startCamera(deviceId: string): Promise<MediaStream> {
  // Without asking, browsers give 640 × 480: "ideal" gets the camera's best up to this.
  const size = { width: { ideal: 4096 }, height: { ideal: 2160 } };
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { ...size, deviceId: { exact: deviceId } } : size
    });
  } catch (e) {
    // The remembered camera is unplugged: use the default one.
    if (deviceId && e instanceof DOMException && e.name === "OverconstrainedError") return startCamera("");
    throw e;
  }
}

export function stopCamera(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

export async function listCameras(): Promise<{ id: string; name: string }[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === "videoinput")
    .map((d, i) => ({ id: d.deviceId, name: d.label || `Camera ${i + 1}` }));
}

export function cameraProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError") {
    return "Obsidian isn't allowed to use the camera. On a Mac: System Settings → Privacy & Security → Camera.";
  }
  if (name === "NotFoundError") return "No camera found. Plug one in and try again.";
  if (name === "NotReadableError") return "The camera is busy. Close other apps using it and try again.";
  return "The camera couldn't start. Try again, or pick another camera.";
}
