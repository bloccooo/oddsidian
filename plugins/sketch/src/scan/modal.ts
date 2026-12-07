// The scan window, three steps: take a photo, put the corners on the paper, adjust the levels.
import { loadLocal } from "@oddsidian/shared/obsidian";
import { type App, Modal, Notice, Scope } from "obsidian";
import { confirmDiscard } from "../confirm";
import { cameraProblem, listCameras, openCamera, showStream, stopCamera } from "./camera";
import { grabFrame, toCanvas, toWebp } from "./canvas";
import { CornerPicker } from "./corners";
import { type Levels, applyLevels, autoLevels, histogram, removeShadows } from "./levels";
import { LevelsBar } from "./levels-bar";
import { type Pixels, type Quad, outputSize, rotate, warp } from "./warp";

const CAMERA_KEY = "odd-sketch:camera";
/** Longest side of the picture that follows the sliders. */
const PREVIEW_SIDE = 1100;

type Step = "camera" | "corners" | "adjust";

export class ScanModal extends Modal {
  private step: Step = "camera";
  private stream: MediaStream | null = null;
  /** Bumped when leaving the camera step, so a camera that starts late is switched off again. */
  private cameraRun = 0;
  private photo: Pixels | null = null;
  private picker: CornerPicker | null = null;
  private quad: Quad | null = null;
  private turns = 0;
  private shadows = true;
  private levels: Levels = { black: 0, white: 255, mid: 0.5 };
  /** The straightened preview, before levels. */
  private flat: Pixels | null = null;
  private frame = 0;
  private closing = false;
  private saving = false;
  private primary: (() => void) | null = null;

  constructor(
    app: App,
    private readonly save: (webp: ArrayBuffer) => Promise<void>
  ) {
    super(app);
    this.scope = new Scope();
    this.scope.register([], "Escape", () => {
      this.close();
      return false;
    });
  }

  override onOpen() {
    this.modalEl.addClass("odd-sketch-modal", "odd-sketch-scan");
    this.modalEl.tabIndex = -1;
    this.modalEl.addEventListener("keydown", (e) => {
      const onControl = (e.target as HTMLElement).closest("button, select, input");
      const enter = e.key === "Enter" && (!onControl || e.metaKey || e.ctrlKey);
      const space = e.key === " " && this.step === "camera" && !onControl;
      if (!enter && !space) return;
      e.preventDefault();
      this.primary?.();
    });
    this.showCamera();
  }

  override onClose() {
    this.leaveStep();
    this.contentEl.empty();
  }

  override close() {
    // Only the adjust step has work worth asking about.
    if (this.closing || this.step !== "adjust") {
      super.close();
      return;
    }
    void confirmDiscard(this.app, "Discard this scan?", "The photo won't be kept.", "Keep adjusting").then(
      (discard) => {
        if (!discard) return;
        this.closing = true;
        super.close();
      }
    );
  }

  private leaveStep() {
    this.cameraRun++;
    stopCamera(this.stream);
    this.stream = null;
    this.picker?.destroy();
    this.picker = null;
    window.cancelAnimationFrame(this.frame);
    this.primary = null;
  }

  /** Empties the window for a step: a title, a middle part and a row of buttons. */
  private page(step: Step, title: string) {
    this.leaveStep();
    this.step = step;
    this.contentEl.empty();
    this.contentEl.createDiv({ cls: "odd-sketch-header" }).createSpan({ cls: "odd-sketch-title", text: title });
    const stage = this.contentEl.createDiv({ cls: "odd-sketch-stage" });
    const footer = this.contentEl.createDiv({ cls: "odd-sketch-footer" });
    window.setTimeout(() => this.modalEl.focus(), 0);
    return { stage, footer };
  }

  private main(footer: HTMLElement, text: string, action: () => void): HTMLButtonElement {
    footer.createDiv({ cls: "odd-sketch-spacer" });
    const button = footer.createEl("button", { text, cls: "mod-cta" });
    button.onclick = action;
    this.primary = () => !button.disabled && action();
    return button;
  }

  // ------------------------------------------------------------ 1. camera

  private showCamera() {
    const { stage, footer } = this.page("camera", "Hold your paper in front of the camera");
    const video = stage.createEl("video", { attr: { autoplay: "", playsinline: "" } });
    video.muted = true;
    const status = stage.createDiv({ cls: "odd-sketch-problem" });
    const message = status.createDiv();
    const retry = status.createEl("button", { text: "Try again" });
    const say = (text: string, failed = false) => {
      message.setText(text);
      retry.toggle(failed);
      status.toggle(Boolean(text));
    };

    const select = footer.createEl("select", { cls: "dropdown", attr: { "aria-label": "Camera" } });
    const capture = this.main(footer, "Capture (Space)", () => {
      if (!video.videoWidth) return;
      this.photo = grabFrame(video);
      this.turns = 0;
      this.showCorners();
    });

    /** The camera list, filled even when the current camera shows nothing, so another can be picked. */
    const fill = async (current: string) => {
      const cameras = await listCameras();
      select.empty();
      for (const c of cameras) select.createEl("option", { value: c.id, text: c.name });
      if (cameras.some((c) => c.id === current)) select.value = current;
      select.toggle(cameras.length > 0);
    };

    let chosen = loadLocal(this.app, CAMERA_KEY, "");
    const start = async () => {
      const run = ++this.cameraRun;
      const wanted = () => run === this.cameraRun;
      stopCamera(this.stream);
      this.stream = null;
      video.srcObject = null;
      capture.disabled = true;
      say("Starting the camera…");
      try {
        await fill(chosen);
        const stream = await openCamera({
          deviceId: chosen,
          wanted,
          show: (s) => {
            this.stream = s;
            return showStream(video, s);
          }
        });
        if (!stream || !wanted()) return stopCamera(stream);
        say("");
        capture.disabled = false;
        await fill(stream.getVideoTracks()[0]?.getSettings().deviceId ?? chosen);
      } catch (e) {
        if (!wanted()) return;
        console.warn("[odd-sketch] camera", e);
        say(cameraProblem(e), true);
        await fill(chosen);
      }
    };
    select.addEventListener("change", () => {
      chosen = select.value;
      this.app.saveLocalStorage(CAMERA_KEY, chosen);
      this.modalEl.focus();
      void start();
    });
    retry.onclick = () => void start();
    void start();
  }

  // ------------------------------------------------------------ 2. corners

  private showCorners() {
    const { stage, footer } = this.page("corners", "Drag the corners onto your paper");
    this.picker = new CornerPicker(stage, this.photo!);
    footer.createEl("button", { text: "Retake" }).onclick = () => this.showCamera();
    this.main(footer, "Next", () => {
      this.quad = this.picker!.quad;
      this.showAdjust();
    });
  }

  // ------------------------------------------------------------ 3. adjust

  private showAdjust() {
    const { stage, footer } = this.page("adjust", "Adjust");
    const preview = stage.createEl("canvas");
    const controls = this.contentEl.createDiv({ cls: "odd-sketch-adjust" });
    this.contentEl.insertBefore(controls, footer);

    const bar = new LevelsBar(controls, (levels) => {
      this.levels = levels;
      redraw();
    });
    const redraw = () => {
      window.cancelAnimationFrame(this.frame);
      this.frame = window.requestAnimationFrame(() => toCanvas(applyLevels(this.flat!, this.levels), preview));
    };
    /** After straightening, rotating or toggling shadows: new base picture, new automatic levels. */
    const rebuild = () => {
      this.flat = this.process(PREVIEW_SIDE);
      this.levels = autoLevels(this.flat);
      bar.show(this.levels, histogram(this.flat));
      redraw();
    };

    const options = controls.createDiv({ cls: "odd-sketch-options" });
    const label = options.createEl("label");
    const check = label.createEl("input", { attr: { type: "checkbox" } });
    check.checked = this.shadows;
    label.appendText("Remove shadows");
    check.onchange = () => {
      this.shadows = check.checked;
      rebuild();
    };
    options.createEl("button", { text: "Auto" }).onclick = rebuild;
    options.createEl("button", { text: "Rotate" }).onclick = () => {
      this.turns = (this.turns + 1) % 4;
      rebuild();
    };

    footer.createEl("button", { text: "Retake" }).onclick = () => this.showCamera();
    footer.createEl("button", { text: "Corners" }).onclick = () => {
      const quad = this.quad!;
      this.showCorners();
      this.picker!.set(quad);
    };
    this.main(footer, "Insert", () => void this.insert());
    rebuild();
  }

  /** Straightened, turned and shadow-free, with its longest side at most `maxSide`. */
  private process(maxSide: number): Pixels {
    let out = warp(this.photo!, this.quad!, outputSize(this.quad!, maxSide));
    for (let i = 0; i < this.turns; i++) out = rotate(out);
    return this.shadows ? removeShadows(out) : out;
  }

  private async insert() {
    if (this.saving) return;
    this.saving = true;
    try {
      await this.save(await toWebp(applyLevels(this.process(2560), this.levels)));
      this.closing = true;
      this.close();
    } catch (e) {
      console.error("[odd-sketch]", e);
      new Notice("Couldn't save your scan. It's still here: try Insert again.", 10_000);
    } finally {
      this.saving = false;
    }
  }
}
