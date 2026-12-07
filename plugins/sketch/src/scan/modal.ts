// The scan window, three steps: take a photo, put the corners on the paper, adjust the picture.
import { type App, Modal, Notice, Scope } from "obsidian";
import { confirmDiscard } from "../confirm";
import { AdjustStep, type Edits, newEdits } from "./adjust";
import { toWebp } from "./canvas";
import { showCapture } from "./capture";
import { CornerPicker } from "./corners";
import { WHOLE } from "./crop";
import type { Pixels, Quad } from "./warp";

type Step = "camera" | "corners" | "adjust";

export class ScanModal extends Modal {
  private step: Step = "camera";
  /** Switches off whatever the current step started. */
  private cleanup: (() => void) | null = null;
  private photo: Pixels | null = null;
  private quad: Quad | null = null;
  private edits: Edits = newEdits();
  private adjust: AdjustStep | null = null;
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
      if (this.step === "adjust" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        this.adjust?.undo();
        return;
      }
      // A focused button or list handles Enter and Space itself.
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
    this.cleanup?.();
    this.cleanup = null;
    this.adjust = null;
    this.primary = null;
  }

  /** Empties the window for a step: maybe a title, a middle part and a row of buttons. */
  private page(step: Step, title = "") {
    this.leaveStep();
    this.step = step;
    this.contentEl.empty();
    this.modalEl.toggleClass("is-untitled", !title);
    if (title)
      this.contentEl.createDiv({ cls: "odd-sketch-header" }).createSpan({ cls: "odd-sketch-title", text: title });
    const stage = this.contentEl.createDiv({ cls: "odd-sketch-stage" });
    const footer = this.contentEl.createDiv({ cls: "odd-sketch-footer" });
    window.setTimeout(() => this.modalEl.focus(), 0);
    return { stage, footer };
  }

  private main(footer: HTMLElement, text: string, action: () => void) {
    footer.createDiv({ cls: "odd-sketch-spacer" });
    footer.createEl("button", { text, cls: "mod-cta" }).onclick = action;
    this.primary = action;
  }

  private showCamera() {
    const { stage, footer } = this.page("camera");
    const step = showCapture(this.app, { modal: this.modalEl, stage, footer }, (photo) => {
      this.photo = photo;
      this.quad = null;
      this.edits = newEdits();
      this.showCorners();
    });
    this.primary = step.capture;
    this.cleanup = step.destroy;
  }

  private showCorners() {
    const { stage, footer } = this.page("corners", "Drag the corners onto your paper");
    const picker = new CornerPicker(stage, this.photo!);
    if (this.quad) picker.set(this.quad);
    this.cleanup = () => picker.destroy();
    footer.createEl("button", { text: "Retake" }).onclick = () => this.showCamera();
    this.main(footer, "Next", () => {
      // The crop and the erased spots no longer line up once the corners move.
      if (JSON.stringify(picker.quad) !== JSON.stringify(this.quad))
        Object.assign(this.edits, { crop: WHOLE, strokes: [] });
      this.quad = [...picker.quad];
      this.showAdjust();
    });
  }

  private showAdjust() {
    const { stage, footer } = this.page("adjust", "Adjust");
    const controls = this.contentEl.createDiv({ cls: "odd-sketch-adjust" });
    this.contentEl.insertBefore(controls, footer);
    const adjust = new AdjustStep(stage, controls, this.photo!, this.quad!, this.edits, () => this.modalEl.focus());
    this.adjust = adjust;
    this.cleanup = () => adjust.destroy();
    footer.createEl("button", { text: "Retake" }).onclick = () => this.showCamera();
    footer.createEl("button", { text: "Corners" }).onclick = () => this.showCorners();
    this.main(footer, "Insert", () => void this.insert(adjust));
    // While cropping, Enter first confirms the crop.
    this.primary = () => (adjust.cropping ? adjust.setCropping(false) : void this.insert(adjust));
  }

  private async insert(adjust: AdjustStep) {
    if (this.saving) return;
    this.saving = true;
    try {
      await this.save(await toWebp(adjust.render(2560)));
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
