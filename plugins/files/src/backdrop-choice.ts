// Background behind pictures and 3D models: the cycle and its labels. No Obsidian imports (tested).

export const BACKDROPS = ["none", "checkers", "black", "white"] as const;
export type Backdrop = (typeof BACKDROPS)[number];

export function parseBackdrop(value: unknown): Backdrop {
  return BACKDROPS.includes(value as Backdrop) ? (value as Backdrop) : "none";
}

export function nextBackdrop(current: Backdrop): Backdrop {
  return BACKDROPS[(BACKDROPS.indexOf(current) + 1) % BACKDROPS.length]!;
}

/** Tooltip of the button: what's shown now, and what a click does. */
export function backdropLabel(current: Backdrop): string {
  const names: Record<Backdrop, string> = {
    none: "page colour",
    checkers: "checkerboard",
    black: "black",
    white: "white"
  };
  return `Background: ${names[current]} (click for ${names[nextBackdrop(current)]})`;
}
