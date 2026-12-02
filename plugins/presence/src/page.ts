import { renderAvatar } from "@oddsidian/shared/identity";
import { FileView, Notice, setIcon } from "obsidian";
import type PresencePlugin from "./main";
import { CONFLICT_TIP, bannerText, describeOnFile, firstChangeText, nameOf, warningKey } from "./model";

/**
 * On open pages:
 * - avatars after the file name in the view header (who's looking at it / has unsynced changes),
 *   plus a warning icon when 2+ computers have it unsynced;
 * - a banner under the header when another computer has unsynced changes to it;
 * - a notice on your first change to such a page when the banner isn't showing.
 *
 * Private DOM: `.view-header-title-container` and `.view-header` inside a view (guarded: if
 * Obsidian renames them, avatars and banner just don't show; the notice still works).
 */
export class PageDecorations {
  private readonly heads = new Map<FileView, HTMLElement>();
  private readonly banners = new Map<FileView, HTMLElement>();
  /** Banners closed with "Got it", by warningKey (same file + same people). */
  private readonly dismissed = new Set<string>();
  /** First-change notices already shown, by warningKey. */
  private readonly warned = new Set<string>();

  constructor(private readonly plugin: PresencePlugin) {}

  destroy() {
    for (const el of [...this.heads.values(), ...this.banners.values()]) el.remove();
    this.heads.clear();
    this.banners.clear();
  }

  render() {
    try {
      this.renderAll();
    } catch (e) {
      console.warn("[odd-presence] drawing on pages failed", e);
    }
  }

  /** This person just changed `path` (typing, or a canvas/table save). */
  userChanged(path: string | undefined) {
    if (!path) return;
    const others = this.plugin.summary?.othersDirty.get(path);
    if (!others?.length) return;
    const key = warningKey(path, others);
    if (this.warned.has(key)) return;
    const bannerShown = [...this.banners].some(([view, el]) => view.file?.path === path && el.isShown());
    if (bannerShown) return;
    this.warned.add(key);
    new Notice(
      firstChangeText(path, others, this.plugin.me(), (id) => this.plugin.who(id)),
      12_000
    );
  }

  private renderAll() {
    const alive = new Set<FileView>();
    this.plugin.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!(view instanceof FileView)) return;
      alive.add(view);
      this.renderHead(view);
      this.renderBanner(view);
    });
    for (const map of [this.heads, this.banners]) {
      for (const [view, el] of [...map]) {
        if (!alive.has(view)) {
          el.remove();
          map.delete(view);
        }
      }
    }
  }

  private renderHead(view: FileView) {
    const summary = this.plugin.summary;
    const path = view.file?.path;
    const people = (path && summary?.files.get(path)) || [];
    const conflict = Boolean(path && summary?.conflicts.has(path));
    let el = this.heads.get(view);
    if (!people.length && !conflict) {
      el?.remove();
      this.heads.delete(view);
      return;
    }
    const container = view.containerEl.querySelector<HTMLElement>(".view-header-title-container");
    if (!container) return;
    if (!el || el.parentElement !== container) {
      el?.remove();
      el = container.createSpan({ cls: "odd-presence-head" });
      this.heads.set(view, el);
    }
    const sig = JSON.stringify([people, conflict, people.map((p) => this.plugin.who(p.person))]);
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.empty();
    for (const p of people) {
      const who = this.plugin.who(p.person);
      const a = renderAvatar(el, { name: who.name, initial: who.initial, color: who.color, person: null }, 18);
      a.addClass("odd-presence-avatar");
      a.toggleClass("is-faded", !p.viewing && p.offline);
      a.setAttr("aria-label", `${nameOf(who, p.self)}: ${describeOnFile(p)}`);
      if (p.dirty) a.createSpan({ cls: "odd-presence-dot" });
    }
    if (conflict) {
      const w = el.createSpan({ cls: "odd-presence-conflict", attr: { "aria-label": CONFLICT_TIP } });
      setIcon(w, "triangle-alert");
    }
  }

  private renderBanner(view: FileView) {
    const path = view.file?.path;
    const others = (path && this.plugin.summary?.othersDirty.get(path)) || [];
    const key = path ? warningKey(path, others) : "";
    let el = this.banners.get(view);
    if (!others.length || this.dismissed.has(key)) {
      el?.remove();
      this.banners.delete(view);
      return;
    }
    const header = view.containerEl.querySelector<HTMLElement>(":scope > .view-header");
    if (!header) return;
    if (!el || el.previousElementSibling !== header) {
      el?.remove();
      el = createDiv({ cls: "odd-presence-banner" });
      header.insertAdjacentElement("afterend", el);
      this.banners.set(view, el);
    }
    const text = bannerText(others, this.plugin.me(), (id) => this.plugin.who(id));
    if (el.dataset.key === key && el.dataset.text === text) return;
    el.dataset.key = key;
    el.dataset.text = text;
    el.empty();
    setIcon(el.createSpan({ cls: "odd-presence-banner-icon" }), "triangle-alert");
    el.createSpan({ cls: "odd-presence-banner-text", text });
    const ok = el.createEl("button", { text: "Got it" });
    ok.onclick = () => {
      this.dismissed.add(key);
      this.render();
    };
  }
}
