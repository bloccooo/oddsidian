import { RIBBON_ITEMS_METHOD, type RibbonItem } from "@oddsidian/shared/ribbon";
import { collectFromPlugins } from "@oddsidian/shared/obsidian";
import { debounce } from "obsidian";
import type ExplorerPlugin from "../main";

const HIDDEN_CLS = "odd-tidy-hidden";
const ITEM_CLS = "odd-ribbon-item";

/** Obsidian's private left-bar registry. Item ids are "<plugin id>:<title>", e.g. "canvas:Create new canvas". */
interface RibbonRegistryItem {
  id?: string;
  buttonEl?: HTMLElement;
}
interface LeftRibbonPrivate {
  containerEl?: HTMLElement;
  items?: RibbonRegistryItem[];
}

/** Obsidian's own buttons the team can hide (by the plugin id at the start of the item id). */
const HIDEABLE = {
  hideCanvasRibbon: "canvas:",
  hideSwitcherRibbon: "switcher:",
  hideCommandPaletteRibbon: "command-palette:"
} as const;
export type RibbonHideSetting = keyof typeof HIDEABLE;

/**
 * Odd Explorer owns the left bar, like it owns the file list:
 * - hides Obsidian's own buttons the team doesn't need (canvas, quick switcher, command palette);
 * - draws the other Odd plugins' custom buttons in the bottom group, or at the very top when they
 *   ask for it (Odd Identity's people button, at the top while there's no profile…): they publish `oddRibbonItems()` and call `oddRibbonChanged()` (see shared/ribbon).
 *
 * Reads private Obsidian internals (`workspace.leftRibbon`, `.side-dock-settings`): guarded, and
 * if an update changes them the hidden buttons show again and `oddRibbonHost()` answers false,
 * so the plugins fall back to normal left-bar icons.
 */
export class RibbonController {
  private readonly els = new Map<string, HTMLElement>();
  private items: RibbonItem[] = [];
  /** Later than the caller's own work (and after a disabled plugin left the registry). */
  readonly collectSoon = debounce(() => this.collect(), 50, true);

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.plugin.registerEvent(app.workspace.on("layout-change", () => this.apply()));
    app.workspace.onLayoutReady(() => this.collect());
  }

  unload() {
    for (const el of this.els.values()) el.remove();
    this.els.clear();
    for (const el of Array.from(document.querySelectorAll(`.${HIDDEN_CLS}`))) el.removeClass(HIDDEN_CLS);
  }

  /** Whether the custom buttons can be drawn (the bottom group exists). */
  get hosting(): boolean {
    return this.slot() !== null;
  }

  private collect() {
    try {
      this.items = collectFromPlugins<RibbonItem[]>(this.plugin.app, RIBBON_ITEMS_METHOD)
        .flat()
        .filter((i) => i && typeof i.id === "string" && typeof i.render === "function");
    } catch (e) {
      console.warn("[odd-explorer] collecting left bar buttons failed", e);
      this.items = [];
    }
    this.apply();
  }

  apply() {
    try {
      this.applyHidden();
      this.drawItems();
    } catch (e) {
      console.warn("[odd-explorer] updating the left bar failed", e);
    }
  }

  private applyHidden() {
    const { settings } = this.plugin;
    for (const item of this.ribbon()?.items ?? []) {
      const key = (Object.keys(HIDEABLE) as RibbonHideSetting[]).find((k) => item.id?.startsWith(HIDEABLE[k]));
      if (key) item.buttonEl?.toggleClass(HIDDEN_CLS, settings[key]);
    }
  }

  private drawItems() {
    const slots = { bottom: this.slot(), top: this.topSlot() };
    const wanted = new Set(this.items.map((i) => i.id));
    for (const [id, el] of this.els) {
      if (!wanted.has(id) || !slots.bottom) {
        el.remove();
        this.els.delete(id);
      }
    }
    if (!slots.bottom) return;
    // Top of each group, in order (prepended in reverse).
    const sorted = [...this.items].sort((a, b) => a.order - b.order);
    for (const item of sorted.reverse()) {
      const slot = (item.group === "top" ? slots.top : null) ?? slots.bottom;
      let el = this.els.get(item.id);
      if (!el) {
        el = createDiv({ cls: ["side-dock-ribbon-action", "clickable-icon", ITEM_CLS] });
        this.els.set(item.id, el);
      }
      el.onclick = (e) => item.onClick(e);
      try {
        item.render(el);
      } catch (e) {
        console.warn(`[odd-explorer] drawing the left bar button ${item.id} failed`, e);
      }
      slot.prepend(el);
    }
  }

  private ribbon(): LeftRibbonPrivate | undefined {
    return (this.plugin.app.workspace as unknown as { leftRibbon?: LeftRibbonPrivate }).leftRibbon;
  }

  /** The top group of the left bar (Obsidian's and plugins' buttons). */
  private topSlot(): HTMLElement | null {
    return this.ribbon()?.containerEl?.querySelector<HTMLElement>(".side-dock-actions") ?? null;
  }

  /** The bottom group of the left bar (above vault switcher / help / settings). */
  private slot(): HTMLElement | null {
    return this.ribbon()?.containerEl?.querySelector<HTMLElement>(".side-dock-settings") ?? null;
  }
}
