import {
  EXPLORER_BADGES_METHOD,
  type ExplorerBadge,
  type ExplorerDecorations,
  type MergedBadges,
  badgesSignature,
  mergeDecorations
} from "@oddsidian/shared";
import { collectFromPlugins } from "@oddsidian/shared/obsidian";
import { debounce, setIcon } from "obsidian";
import type ExplorerPlugin from "../main";
import { cssString } from "../icons/value";

const BADGES_CLS = "odd-badges";
const EMPTY: MergedBadges = { own: new Map(), rollup: new Map(), nameColors: new Map() };

/**
 * Badges of every Odd plugin after file and folder names in the file list (git state, shared,
 * who's there…). Odd Explorer is the only plugin touching the file list: the others publish
 * `oddExplorerBadges()` and call `oddExplorerBadgesChanged()` (see shared/explorer-badges).
 *
 * Private DOM (`.nav-file-title[data-path]`, `.nav-folder.is-collapsed`): one span per row,
 * re-applied when Obsidian redraws the list (MutationObserver). If Obsidian renames these,
 * badges just stop showing.
 */
export class ExplorerBadges {
  private merged: MergedBadges = EMPTY;
  private style!: HTMLStyleElement;
  private lastCss = "";
  private readonly observers = new Map<HTMLElement, MutationObserver>();
  private frame = 0;
  /** Later than the caller's own work (and after a disabled plugin left the registry). */
  readonly collectSoon = debounce(() => this.collect(), 50, true);

  constructor(private readonly plugin: ExplorerPlugin) {}

  load() {
    const { app } = this.plugin;
    this.style = document.head.createEl("style", { attr: { id: "odd-explorer-name-colors" } });
    this.plugin.registerEvent(app.workspace.on("layout-change", () => this.observe()));
    app.workspace.onLayoutReady(() => {
      this.observe();
      this.collect();
    });
  }

  unload() {
    for (const o of this.observers.values()) o.disconnect();
    this.observers.clear();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.style?.remove();
    for (const el of Array.from(document.querySelectorAll(`.${BADGES_CLS}`))) el.remove();
  }

  private collect() {
    try {
      const sources = collectFromPlugins<ExplorerDecorations>(this.plugin.app, EXPLORER_BADGES_METHOD).filter(
        (s) => s && s.badges instanceof Map
      );
      this.merged = mergeDecorations(sources);
    } catch (e) {
      console.warn("[odd-explorer] collecting badges failed", e);
      this.merged = EMPTY;
    }
    this.renderCss();
    this.schedule();
  }

  /** One observer per file list (there's usually one). */
  private observe() {
    const alive = new Set<HTMLElement>();
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("file-explorer")) {
      const el = leaf.view.containerEl;
      alive.add(el);
      if (this.observers.has(el)) continue;
      const o = new MutationObserver((records) => {
        if (records.some((r) => !isOurs(r))) this.schedule();
      });
      o.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
      this.observers.set(el, o);
    }
    for (const [el, o] of [...this.observers]) {
      if (!alive.has(el)) {
        o.disconnect();
        this.observers.delete(el);
      }
    }
    this.schedule();
  }

  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      try {
        this.render();
      } catch (e) {
        console.warn("[odd-explorer] drawing badges failed", e);
      }
    });
  }

  private render() {
    for (const container of this.observers.keys()) {
      const rows = container.querySelectorAll<HTMLElement>(".nav-file-title[data-path], .nav-folder-title[data-path]");
      for (const row of Array.from(rows)) this.renderRow(row);
    }
  }

  private renderRow(row: HTMLElement) {
    const path = row.dataset.path ?? "";
    let badges = this.merged.own.get(path) ?? [];
    if (row.hasClass("nav-folder-title") && row.parentElement?.hasClass("is-collapsed")) {
      const inside = this.merged.rollup.get(path) ?? [];
      const shown = new Set(badges.map((b) => `${b.kind}\u0000${b.key}`));
      badges = [...badges, ...inside.filter((b) => !shown.has(`${b.kind}\u0000${b.key}`))];
    }
    let el = row.querySelector<HTMLElement>(`:scope > .${BADGES_CLS}`);
    if (!badges.length) {
      el?.remove();
      return;
    }
    // Keep ours last (after the extension tag), even if Obsidian added something after it.
    if (!el) el = row.createSpan({ cls: BADGES_CLS });
    else if (el.nextSibling) row.appendChild(el);
    const sig = badgesSignature(badges);
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.empty();
    for (const b of badges) renderBadge(el, b);
  }

  private renderCss() {
    const rules: string[] = [];
    for (const [path, color] of this.merged.nameColors) {
      const p = cssString(path);
      rules.push(
        `.nav-file-title[data-path=${p}] .nav-file-title-content, ` +
          `.nav-folder-title[data-path=${p}] .nav-folder-title-content { color: ${safeColor(color)}; }`
      );
    }
    const css = rules.join("\n");
    if (css === this.lastCss) return;
    this.lastCss = css;
    this.style.textContent = css;
  }
}

function renderBadge(parent: HTMLElement, b: ExplorerBadge) {
  const el = parent.createSpan({ cls: ["odd-badge", `mod-${b.kind}`] });
  el.toggleClass("is-faded", Boolean(b.faded));
  if (b.tooltip) el.setAttr("aria-label", b.tooltip);
  const color = b.color ? safeColor(b.color) : "";
  if (b.kind === "avatar") {
    el.setText(b.text ?? "?");
    if (color) el.style.background = color;
  } else if (b.kind === "icon") {
    setIcon(el, b.icon ?? "circle");
    el.toggleClass("is-filled", Boolean(b.filled));
    if (color) el.style.color = color;
  } else {
    el.setText(b.text ?? "");
    if (color) el.style.color = color;
  }
  if (b.dot) el.createSpan({ cls: "odd-badge-dot" });
}

/** Colours come from other plugins: allow `#hex`, `var(--x)`, named colours, rgb()/hsl(). */
function safeColor(c: string): string {
  return /^(#[0-9a-f]{3,8}|var\(--[\w-]+\)|[a-z]+|(rgb|hsl)a?\([\d\s.,%]+\))$/i.test(c.trim()) ? c.trim() : "inherit";
}

/** A change made by us (inside or adding a badges span): don't redraw for it. */
function isOurs(r: MutationRecord): boolean {
  const target = r.target as HTMLElement;
  if (target.closest?.(`.${BADGES_CLS}`)) return true;
  if (r.type !== "childList") return false;
  const nodes = [...Array.from(r.addedNodes), ...Array.from(r.removedNodes)];
  return nodes.length > 0 && nodes.every((n) => (n as HTMLElement).hasClass?.(BADGES_CLS));
}
