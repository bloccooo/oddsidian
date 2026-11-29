// A small floating panel (tag picker, long text, sort and filter settings), styled like
// Obsidian's menus. One at a time; closes on a click outside or Escape.

export interface PopoverOptions {
  anchor: HTMLElement;
  cls: string;
  /** "cell" popovers close when the table is redrawn; toolbar ones stay open. */
  kind: string;
  /** "below" the anchor (default) or "over" it (covering a cell, like editing in place). */
  placement?: "below" | "over";
  minWidth?: number;
  onClose?: () => void;
}

let current: Popover | null = null;
let lastClosed = { kind: "", at: 0 };

export class Popover {
  readonly el: HTMLElement;
  private closed = false;
  /** Where the anchor was when opened (it may be redrawn away while the panel is open). */
  private readonly rect: DOMRect;
  private readonly resize: ResizeObserver;

  constructor(private opts: PopoverOptions) {
    current?.close();
    current = this;
    const doc = opts.anchor.ownerDocument;
    this.el = doc.body.createDiv({ cls: `odd-table-popover ${opts.cls}` });
    const win = doc.defaultView ?? window;
    this.rect = opts.anchor.getBoundingClientRect();
    this.el.style.maxWidth = `${win.innerWidth - 16}px`;
    if (opts.minWidth) this.el.style.minWidth = `${Math.round(Math.min(opts.minWidth, win.innerWidth - 16))}px`;
    this.place();
    // Content is usually added after opening, and grows (filters, tags): keep it inside the window.
    this.resize = new ResizeObserver(() => this.place());
    this.resize.observe(this.el);
    doc.addEventListener("mousedown", this.onDown, true);
    this.el.addEventListener("keydown", this.onKey);
  }

  get kind() {
    return this.opts.kind;
  }

  /** Positions the panel at its anchor, kept inside the window. Call again after the content grows. */
  place() {
    const r = this.rect;
    const win = this.opts.anchor.ownerDocument.defaultView ?? window;
    const top = this.opts.placement === "over" ? r.top : r.bottom + 4;
    this.el.style.left = `${Math.round(r.left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
    const box = this.el.getBoundingClientRect();
    if (box.right > win.innerWidth - 8) this.el.style.left = `${Math.max(8, win.innerWidth - 8 - box.width)}px`;
    if (box.bottom > win.innerHeight - 8) {
      const above = (this.opts.placement === "over" ? r.bottom : r.top - 4) - box.height;
      this.el.style.top = `${Math.max(8, Math.min(above, win.innerHeight - 8 - box.height))}px`;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.resize.disconnect();
    this.opts.anchor.ownerDocument.removeEventListener("mousedown", this.onDown, true);
    this.el.remove();
    if (current === this) current = null;
    lastClosed = { kind: this.opts.kind, at: Date.now() };
    this.opts.onClose?.();
  }

  private onDown = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (!target || this.el.contains(target)) return;
    // Our link suggestions, Obsidian menus and modals opened from the panel don't close it.
    if (target.closest(".odd-table-suggest, .menu, .modal-container")) return;
    this.close();
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };
}

export function closePopover(kind?: string) {
  if (current && (!kind || current.kind === kind)) current.close();
}

export function openPopoverKind(): string | null {
  return current?.kind ?? null;
}

/** True right after a popover of this kind closed: a click on its own button shouldn't reopen it. */
export function justClosed(kind: string): boolean {
  return lastClosed.kind === kind && Date.now() - lastClosed.at < 300;
}
