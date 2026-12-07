// Histogram with the three level handles: black, midpoint, white.
import { type Levels, MAX_MID, MIN_GAP, MIN_MID } from "./levels";

type Handle = "black" | "mid" | "white";
const LABELS: Record<Handle, string> = { black: "Black point", mid: "Midpoint", white: "White point" };

export class LevelsBar {
  private readonly graph: HTMLCanvasElement;
  private readonly track: HTMLElement;
  private readonly handles: Record<Handle, HTMLElement>;
  private levels: Levels = { black: 0, white: 255, mid: 0.5 };

  constructor(
    parent: HTMLElement,
    private readonly onChange: (levels: Levels) => void
  ) {
    const root = parent.createDiv({ cls: "odd-sketch-levels" });
    this.graph = root.createEl("canvas");
    this.graph.width = 256;
    this.graph.height = 48;
    this.track = root.createDiv({ cls: "odd-sketch-track" });
    const make = (which: Handle) => {
      const el = this.track.createEl("button", {
        cls: `odd-sketch-level is-${which}`,
        attr: { "aria-label": LABELS[which] }
      });
      el.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        el.focus();
        el.setPointerCapture(e.pointerId);
      });
      el.addEventListener("pointermove", (e) => {
        if (!el.hasPointerCapture(e.pointerId)) return;
        const r = this.track.getBoundingClientRect();
        this.set(which, ((e.clientX - r.left) / r.width) * 255);
      });
      el.addEventListener("keydown", (e) => {
        const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (!step) return;
        e.preventDefault();
        this.set(which, this.position(which) + step * (e.shiftKey ? 10 : 2));
      });
      return el;
    };
    this.handles = { black: make("black"), mid: make("mid"), white: make("white") };
  }

  private position(which: Handle): number {
    const { black, white, mid } = this.levels;
    return which === "mid" ? black + mid * (white - black) : this.levels[which];
  }

  private set(which: Handle, value: number) {
    const v = Math.min(255, Math.max(0, value));
    const { black, white } = this.levels;
    if (which === "black") this.levels = { ...this.levels, black: Math.round(Math.min(v, white - MIN_GAP)) };
    else if (which === "white") this.levels = { ...this.levels, white: Math.round(Math.max(v, black + MIN_GAP)) };
    else {
      const mid = (v - black) / Math.max(1, white - black);
      this.levels = { ...this.levels, mid: Math.min(MAX_MID, Math.max(MIN_MID, mid)) };
    }
    this.place();
    this.onChange(this.levels);
  }

  /** New picture or "Auto": shows these values and the picture's histogram. */
  show(levels: Levels, bins: number[]) {
    this.levels = levels;
    const ctx = this.graph.getContext("2d")!;
    const { width, height } = this.graph;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = getComputedStyle(this.graph).color;
    // Square root: paper is nearly all of the picture and would flatten everything else.
    const max = Math.sqrt(Math.max(1, ...bins));
    bins.forEach((n, x) => {
      const h = (Math.sqrt(n) / max) * height;
      ctx.fillRect(x, height - h, 1, h);
    });
    this.place();
  }

  private place() {
    for (const which of ["black", "mid", "white"] as const) {
      this.handles[which].style.left = `${(this.position(which) / 255) * 100}%`;
    }
  }
}
