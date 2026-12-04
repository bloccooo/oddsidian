// Right-click on empty canvas space → "Add comment here". Obsidian has no event for that menu,
// so: a capture listener notes the spot, and the next menu shown gets the item (if Obsidian
// shows none, we show one with just our item).
import { FileView, Menu, type Plugin, type TFile, type View } from "obsidian";
import { backgroundPoint } from "./canvas";

/**
 * How long to wait for Obsidian's own menu after a right-click before showing ours. Obsidian
 * opens it in the same event, so a few ms is plenty; it only has to come after their handler.
 */
const OWN_MENU_DELAY_MS = 30;

export interface CanvasSpot {
  view: View;
  file: TFile;
  x: number;
  y: number;
}

type Show = (this: Menu, ...args: unknown[]) => unknown;

export function hookCanvasBackgroundMenu(plugin: Plugin, onSpot: (spot: CanvasSpot) => void) {
  const { app } = plugin;
  /** A right-click on empty canvas space, waiting for its menu (Obsidian's, or ours). */
  let pending: CanvasSpot | null = null;
  /** Set on unload: a patch another plugin stacked on top of ours can't be removed, so it must do nothing. */
  let disposed = false;

  const addItem = (menu: Menu, spot: CanvasSpot) =>
    menu.addItem((item) =>
      item
        .setTitle("Add comment here")
        .setIcon("message-square-plus")
        .onClick(() => onSpot(spot))
    );

  const onContextMenu = (e: MouseEvent) => {
    pending = null;
    const target = e.target;
    if (!(target instanceof Node)) return;
    const view = app.workspace.getLeavesOfType("canvas").find((l) => l.view.containerEl.contains(target))?.view;
    const file = view instanceof FileView ? view.file : null;
    if (!view || !file) return;
    const p = backgroundPoint(view, e);
    if (!p) return;
    const spot = { view, file, ...p };
    pending = spot;
    window.setTimeout(() => {
      if (pending !== spot || disposed) return;
      pending = null;
      const menu = new Menu();
      addItem(menu, spot);
      menu.showAtMouseEvent(e);
    }, OWN_MENU_DELAY_MS);
  };
  plugin.registerDomEvent(document, "contextmenu", onContextMenu, { capture: true });
  plugin.registerEvent(
    app.workspace.on("window-open", (w) =>
      plugin.registerDomEvent(w.doc, "contextmenu", onContextMenu, { capture: true })
    )
  );

  const proto = Menu.prototype as unknown as Record<string, Show | undefined>;
  const take = (menu: Menu) => {
    const spot = pending;
    if (!spot || disposed) return;
    pending = null;
    addItem(menu, spot);
  };
  for (const name of ["showAtMouseEvent", "showAtPosition"]) {
    const original = proto[name];
    if (typeof original !== "function") continue;
    const patched: Show = function (...args) {
      take(this);
      return original.apply(this, args);
    };
    proto[name] = patched;
    plugin.register(() => {
      if (proto[name] === patched) proto[name] = original;
    });
  }
  plugin.register(() => {
    disposed = true;
    pending = null;
  });
}
