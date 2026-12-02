// Left bar (ribbon) buttons, coordinated by Odd Explorer (the only plugin touching the left bar
// beyond Obsidian's public `addRibbonIcon`). Types only: no Obsidian imports.
//
// A plugin that wants a custom button in the left bar (bottom group by default, above vault
// switcher, help and settings; or the very top, see `RibbonItem.group`):
// - has a public method `oddRibbonItems(): RibbonItem[]` (RIBBON_ITEMS_METHOD),
// - calls `callPlugins(app, RIBBON_CHANGED)` when its buttons change (or need a redraw).
// Odd Explorer asks every plugin again and redraws. `oddRibbonHost()` (RIBBON_HOST_METHOD) on
// Odd Explorer answers whether it is drawing them: when not (no Odd Explorer, mobile, Obsidian
// changed), the plugin should fall back to a normal `addRibbonIcon`.

export const RIBBON_ITEMS_METHOD = "oddRibbonItems";
export const RIBBON_CHANGED = "oddRibbonChanged";
export const RIBBON_HOST_METHOD = "oddRibbonHost";

/** Suggested `order` values: lower is higher up. */
export const RIBBON_ORDER = { people: 10 } as const;

export interface RibbonItem {
  /** Stable id, e.g. "odd-identity:people". */
  id: string;
  /** Position in its group: lower first (see RIBBON_ORDER). */
  order: number;
  /**
   * Which group: "bottom" (default, above vault switcher / help / settings) or "top" (before
   * every other button, for something that needs attention, like a missing profile).
   */
  group?: "top" | "bottom";
  /**
   * Draws the button's content into `el`, a `side-dock-ribbon-action clickable-icon` div made by
   * Odd Explorer. Called on every redraw: empty it first; classes added to it are yours.
   */
  render(el: HTMLElement): void;
  onClick(e: MouseEvent): void;
}
