// First step: the live camera, or a picture file (chosen, dropped or pasted).
import { loadLocal } from "@oddsidian/shared/obsidian";
import { type App, Notice } from "obsidian";
import { SetupNeeded, cameraProblem, listCameras } from "./camera";
import { pictureIn, readPhoto } from "./photo";
import { createViewfinder } from "./viewfinder";
import type { Pixels } from "./warp";

const CAMERA_KEY = "odd-sketch:camera";
const SETUP_GUIDE = "https://github.com/bloccooo/oddsidian/blob/main/plugins/sketch/CAMERA-MAC.md";

export interface CaptureStep {
  capture: () => void;
  destroy: () => void;
}

export function showCapture(
  app: App,
  parts: { modal: HTMLElement; stage: HTMLElement; footer: HTMLElement },
  taken: (photo: Pixels) => void
): CaptureStep {
  const { modal, stage, footer } = parts;
  const finder = createViewfinder(stage);
  let alive = true;
  const refocus = () => modal.focus();

  const status = stage.createDiv({ cls: "odd-sketch-problem" });
  const message = status.createDiv();
  const actions = status.createDiv({ cls: "odd-sketch-options" });
  const guide = actions.createEl("button", { text: "Setup guide", cls: "mod-cta" });
  guide.onclick = () => window.open(SETUP_GUIDE);
  const retry = actions.createEl("button", { text: "Try again" });
  const say = (text: string, problem?: unknown) => {
    message.setText(text);
    guide.toggle(problem instanceof SetupNeeded);
    actions.toggle(problem !== undefined);
    status.toggle(Boolean(text));
  };

  const camera = footer.createDiv({ cls: "odd-sketch-options" });
  camera.createSpan({ text: "Capture from camera" });
  const select = camera.createEl("select", { cls: "dropdown", attr: { "aria-label": "Camera" } });
  camera.createSpan({ text: "or" });
  const input = footer.createEl("input", { attr: { type: "file", accept: "image/*,.heic,.heif" } });
  input.hide();
  footer.createEl("button", { text: "Use file" }).onclick = () => {
    input.click();
    refocus();
  };
  footer.createDiv({ cls: "odd-sketch-spacer" });
  const button = footer.createEl("button", { text: "Capture", cls: "mod-cta" });

  const capture = async () => {
    if (button.disabled) return;
    const photo = await finder.grab();
    if (photo && alive) taken(photo);
  };
  button.onclick = () => void capture();

  // ------------------------------------------------------------ camera

  /** Filled even when the current camera shows nothing, so another can be picked. */
  const fill = async (current: string) => {
    const cameras = await listCameras();
    select.empty();
    for (const c of cameras) select.createEl("option", { value: c.id, text: c.name });
    if (cameras.some((c) => c.id === current)) select.value = current;
    select.toggle(cameras.length > 0);
  };

  let chosen = loadLocal(app, CAMERA_KEY, "");
  let run = 0;
  const failed = async (e: unknown) => {
    console.warn("[odd-sketch] camera", e);
    button.disabled = true;
    say(cameraProblem(e), e);
    await fill(chosen);
  };
  const start = async () => {
    const mine = ++run;
    const current = () => alive && mine === run;
    button.disabled = true;
    say(finder.starting);
    try {
      await fill(chosen);
      if (!current()) return;
      const used = await finder.start(chosen, (e) => void failed(e));
      if (used === null || !current()) return;
      say("");
      button.disabled = false;
      await fill(used || chosen);
    } catch (e) {
      if (current()) await failed(e);
    }
  };
  select.addEventListener("change", () => {
    chosen = select.value;
    app.saveLocalStorage(CAMERA_KEY, chosen);
    refocus();
    void start();
  });
  retry.onclick = () => {
    refocus();
    void start();
  };

  // ------------------------------------------------------------ files

  const use = async (file: File | null) => {
    if (!file) return;
    try {
      const photo = await readPhoto(file);
      if (alive) taken(photo);
    } catch (e) {
      console.warn("[odd-sketch] photo", e);
      new Notice("Couldn't open that picture. Try a JPG or PNG.", 8000);
    }
  };
  input.onchange = () => void use(pictureIn(input.files));
  stage.addEventListener("dragover", (e) => e.preventDefault());
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    void use(pictureIn(e.dataTransfer?.files));
  });
  const paste = (e: ClipboardEvent) => {
    const file = pictureIn(e.clipboardData?.files);
    if (!file) return;
    e.preventDefault();
    e.stopPropagation();
    void use(file);
  };
  const doc = modal.ownerDocument;
  doc.addEventListener("paste", paste, true);

  void start();
  return {
    capture: () => void capture(),
    destroy: () => {
      alive = false;
      finder.stop();
      doc.removeEventListener("paste", paste, true);
    }
  };
}
