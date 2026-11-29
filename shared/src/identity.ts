// How Odd plugins show people. Import from "@oddsidian/shared/identity".
//
// Odd Identity owns the team profiles (`.people/`) and answers `oddIdentity()`. Other plugins
// ask through `identityApi(app)` and keep working without it: authors are then shown with
// their stored name and a colour derived from it.
import type { App } from "obsidian";
import { pluginMethod } from "./obsidian";
import { type Person, type PersonDisplay, displayFor } from "./people";

export interface IdentityApi {
  /** This device's profile, or null when the person hasn't set one up yet. */
  me(): Person | null;
  /** Every team profile in the vault. */
  people(): Person[];
  /** Opens the "who are you?" window; resolves with the profile, or null if cancelled. */
  setUp(): Promise<Person | null>;
  /** Opens Settings → Odd Identity. */
  openSettings(): void;
}

/**
 * Name of the public method Odd Identity calls on every plugin when a profile changes
 * (a teammate's arrived with a sync, or this person edited theirs). Implement it to redraw.
 */
export const IDENTITY_CHANGED = "oddIdentityChanged";

/** Odd Identity's API, or null when it isn't installed/enabled. */
export function identityApi(app: App): IdentityApi | null {
  return pluginMethod<() => IdentityApi>(app, "oddIdentity")?.() ?? null;
}

/** Name, initial and colour for a stored author (`id` from a profile, `name` as written). */
export function personDisplay(app: App, ref: { id?: string; name?: string }): PersonDisplay {
  return displayFor(identityApi(app)?.people() ?? [], ref);
}

/**
 * A round avatar with the person's initial(s). Styled inline so it looks the same in every
 * plugin without shared CSS; add your own class for spacing.
 */
export function renderAvatar(parent: HTMLElement, d: PersonDisplay, size = 20): HTMLElement {
  const el = parent.createSpan({ cls: "odd-avatar", text: d.initial });
  el.setAttr("aria-label", d.name);
  el.setCssStyles({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: "0",
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: "50%",
    background: d.color,
    color: "#fff",
    fontSize: `${Math.round(size * (d.initial.length > 1 ? 0.42 : 0.5))}px`,
    fontWeight: "600",
    lineHeight: "1",
    userSelect: "none"
  });
  return el;
}
