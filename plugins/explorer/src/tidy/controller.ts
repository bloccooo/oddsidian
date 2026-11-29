import type { View } from "obsidian";
import { loadLocal } from "@oddsidian/shared/obsidian";
import type ExplorerPlugin from "../main";

const AUTO_REVEAL_KEY = "odd-explorer:autoReveal";
const HIDDEN_CLS = "odd-tidy-hidden";

/** Obsidian's private left-bar registry. Item ids look like "canvas:Create new canvas". */
interface RibbonItem {
  id?: string;
  buttonEl?: HTMLElement;
}

/**
 * Small clean-ups of Obsidian's own buttons. Everything here reads private Obsidian internals:
 * guarded, and if an update changes them the buttons simply show again.
 *  - hides the Canvas plugin's "Create new canvas" icon in the left bar (the New… menu has it);
 *  - turns "Auto-reveal current file" from a file list button into a personal setting.
 */
export class TidyButtons {
  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.plugin.registerEvent(app.workspace.on("layout-change", () => this.apply()));
    app.workspace.onLayoutReady(() => this.apply());
  }

  unload() {
    for (const el of Array.from(document.querySelectorAll(`.${HIDDEN_CLS}`))) el.removeClass(HIDDEN_CLS);
  }

  /** Just for you (this device), not shared with the team. On by default, like Obsidian. */
  get autoReveal(): boolean {
    return loadLocal(this.plugin.app, AUTO_REVEAL_KEY, true) === true;
  }

  set autoReveal(on: boolean) {
    this.plugin.app.saveLocalStorage(AUTO_REVEAL_KEY, on);
    this.apply();
  }

  apply() {
    try {
      this.applyCanvasRibbon();
      this.applyAutoReveal();
    } catch (e) {
      console.warn("[odd-explorer] tidying Obsidian's buttons failed", e);
    }
  }

  private applyCanvasRibbon() {
    const hide = this.plugin.settings.hideCanvasRibbon;
    const ribbon = (this.plugin.app.workspace as unknown as { leftRibbon?: { items?: RibbonItem[] } }).leftRibbon;
    for (const item of ribbon?.items ?? []) {
      if (item.id?.startsWith("canvas:")) item.buttonEl?.toggleClass(HIDDEN_CLS, hide);
    }
  }

  private applyAutoReveal() {
    const on = this.autoReveal;
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("file-explorer")) {
      const view = leaf.view as View & { autoReveal?: unknown };
      if (view.getState().autoReveal !== on)
        void view.setState({ ...view.getState(), autoReveal: on }, { history: false });
      if (typeof view.autoReveal === "boolean") view.autoReveal = on;
      autoRevealButton(view.containerEl)?.addClass(HIDDEN_CLS);
    }
  }
}

/**
 * Obsidian's auto-reveal button. By its English label, or else by position: Obsidian's own
 * buttons are New note, New folder, Sort, Auto-reveal, Collapse (if that ever changes, nothing
 * is hidden).
 */
function autoRevealButton(container: HTMLElement): HTMLElement | null {
  const bar = container.querySelector(".nav-buttons-container");
  if (!bar) return null;
  const own = Array.from(bar.querySelectorAll<HTMLElement>(".nav-action-button")).filter(
    (b) => !Array.from(b.classList).some((c) => c.startsWith("odd-"))
  );
  return (
    own.find((b) => b.getAttribute("aria-label") === "Auto-reveal current file") ?? (own.length === 5 ? own[3]! : null)
  );
}
