/**
 * "Active" = real input (key, click, scroll, touch) in the last `minutes()`. Having Obsidian
 * open or focused doesn't count. Calls `onChange` when it flips. No Obsidian imports (tested).
 */
export class Activity {
  private last: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wasActive = true;

  constructor(
    private readonly minutes: () => number,
    private readonly onChange: (active: boolean) => void,
    private readonly now: () => number = Date.now
  ) {
    // Opening Obsidian counts as being there.
    this.last = this.now();
    this.schedule();
  }

  get active(): boolean {
    return this.now() - this.last < this.windowMs();
  }

  /** Last input time (ms). */
  get lastInput(): number {
    return this.last;
  }

  /** Some input happened. Cheap: call it on every key/click. */
  poke = () => {
    this.last = this.now();
    if (!this.wasActive) this.flip();
    this.schedule();
  };

  /** The team setting changed. */
  reset() {
    this.schedule();
    if (this.active !== this.wasActive) this.flip();
  }

  destroy() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private windowMs(): number {
    const m = this.minutes();
    return (Number.isFinite(m) && m > 0 ? m : 5) * 60_000;
  }

  private schedule() {
    // One timer, at the moment the window would expire.
    if (this.timer !== null) clearTimeout(this.timer);
    const left = this.last + this.windowMs() - this.now();
    this.timer = setTimeout(
      () => {
        this.timer = null;
        if (this.active) this.schedule();
        else if (this.wasActive) this.flip();
      },
      Math.max(left, 0) + 50
    );
  }

  private flip() {
    this.wasActive = !this.wasActive;
    this.onChange(this.wasActive);
  }
}
