// How Odd plugins show people. Import from "@oddsidian/shared/identity".
//
// Odd Identity owns the team profiles (`.people/`) and answers `oddIdentity()`. Other plugins
// ask through `identityApi(app)` and keep working without it: authors are then shown with
// their stored name and a colour derived from it.
import type { App } from "obsidian";
import { pluginMethod } from "./obsidian";
import { type Person, type PersonDisplay, displayFor } from "./people";

/** Odd Identity's plugin id (to open its settings tab). */
export const IDENTITY_PLUGIN_ID = "odd-identity";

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

// ---------------------------------------------------------------- people button (presence)

/**
 * Odd Identity's people button (bottom of the left ribbon) shows who's around. Odd Presence
 * answers `oddPresencePeople()` and calls `callPlugins(app, PRESENCE_CHANGED)` when it changes;
 * without Odd Presence the button just shows you.
 */
export const PRESENCE_PEOPLE_METHOD = "oddPresencePeople";
export const PRESENCE_CHANGED = "oddPresenceChanged";

export interface PersonStatus {
  /** Profile id. */
  person: string;
  /** This computer's own person ("see yourself", or another computer of yours). */
  self: boolean;
  status: "active" | "idle" | "offline";
  /** One line for the menu, e.g. "Combat.md" or "2 files not synced". */
  detail: string;
  /** Opened when the line is clicked. */
  file: string | null;
}

export interface PresencePeople {
  /** Teammates to show, active first. */
  people: PersonStatus[];
  /** Plugin id of the presence settings tab. */
  settingsTab: string;
  /** Short connection state for the tooltip/menu, e.g. "Connected" or "Offline: relay not set up". */
  connection: string;
}
