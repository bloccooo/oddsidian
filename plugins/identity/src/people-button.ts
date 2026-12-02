import type { Person } from "@oddsidian/shared";
import { displayFor, initialOf } from "@oddsidian/shared";
import { PRESENCE_PEOPLE_METHOD, type PersonStatus, type PresencePeople } from "@oddsidian/shared/identity";
import { openPluginSettings, pluginMethod } from "@oddsidian/shared/obsidian";
import { type App, Menu, setIcon } from "obsidian";

const MAX_AVATARS = 4;

interface Host {
  app: App;
  me(): Person | null;
  people(): Person[];
  ready(): boolean;
  setUp(): void;
  openSettings(): void;
}

/**
 * The people button at the bottom of the left ribbon (above vault switcher / help / settings):
 * - no profile yet → warning icon, opens "Who are you?";
 * - else your avatar, stacked with the teammates Odd Presence reports (idle faded, offline grey);
 * - click → who's where (click a line to open their file), edit profile, presence settings.
 *
 * Private DOM: `.side-dock-settings` of the left ribbon (guarded). When it can't be found
 * (mobile, or Obsidian changed), `fallback` is used: the normal ribbon icon, for setup only.
 */
export class PeopleButton {
  private el: HTMLElement | null = null;

  constructor(
    private readonly host: Host,
    private readonly fallback: HTMLElement
  ) {}

  destroy() {
    this.el?.remove();
    this.el = null;
  }

  render() {
    const { host } = this;
    const me = host.me();
    const slot = this.slot();
    this.fallback.toggle(!slot && host.ready() && !me);
    if (!slot || !host.ready()) {
      this.el?.remove();
      this.el = null;
      return;
    }
    if (!this.el || this.el.parentElement !== slot) {
      this.el?.remove();
      this.el = createDiv({ cls: "side-dock-ribbon-action clickable-icon odd-people-button" });
      this.el.onclick = (e) => this.onClick(e);
      slot.prepend(this.el);
    }
    const el = this.el;
    el.empty();
    el.toggleClass("odd-identity-missing", !me);
    if (!me) {
      setIcon(el, "user-x");
      el.setAttr("aria-label", "Set up your profile: your teammates don't know who you are yet");
      return;
    }

    const presence = this.presence();
    const others = (presence?.people ?? []).filter((p) => p.person !== me.id);
    const stack = el.createDiv({ cls: "odd-people-stack" });
    avatar(stack, me.name, initialOf(me), me.color, "active");
    const everyone = host.people();
    for (const p of others.slice(0, MAX_AVATARS - 1)) {
      const d = displayFor(everyone, { id: p.person });
      avatar(stack, d.name, d.initial, d.color, p.status);
    }
    if (others.length > MAX_AVATARS - 1) {
      stack.createDiv({ cls: "odd-people-more", text: `+${others.length - (MAX_AVATARS - 1)}` });
    }
    const online = others.filter((p) => p.status !== "offline").length;
    el.setAttr(
      "aria-label",
      presence
        ? online
          ? `${online} teammate${online === 1 ? "" : "s"} here`
          : `You (${me.name}). ${presence.connection}`
        : `You (${me.name})`
    );
  }

  private onClick(e: MouseEvent) {
    const { host } = this;
    const me = host.me();
    if (!me) return host.setUp();
    const presence = this.presence();
    const menu = new Menu();
    const everyone = host.people();
    if (presence) {
      if (!presence.people.length) {
        menu.addItem((i) => i.setTitle(`Nobody else here. ${presence.connection}`).setIcon("users").setDisabled(true));
      }
      for (const p of presence.people) {
        const d = displayFor(everyone, { id: p.person });
        const name = p.self ? `${d.name} (you)` : d.name;
        menu.addItem((i) => {
          i.setTitle(`${name} · ${STATUS_WORD[p.status]}${p.detail ? ` · ${p.detail}` : ""}`).setIcon(
            STATUS_ICON[p.status]
          );
          if (p.file) {
            const file = p.file;
            i.onClick(() => void host.app.workspace.openLinkText(file, "", false));
          } else i.setDisabled(true);
        });
      }
      menu.addSeparator();
    }
    menu.addItem((i) =>
      i
        .setTitle("Edit my profile")
        .setIcon("user-pen")
        .onClick(() => host.openSettings())
    );
    if (presence) {
      menu.addItem((i) =>
        i
          .setTitle("Presence settings")
          .setIcon("radio")
          .onClick(() => openPluginSettings(host.app, presence.settingsTab))
      );
    }
    menu.showAtMouseEvent(e);
  }

  private presence(): PresencePeople | null {
    try {
      return pluginMethod<() => PresencePeople>(this.host.app, PRESENCE_PEOPLE_METHOD)?.() ?? null;
    } catch {
      return null;
    }
  }

  /** The bottom group of the left ribbon (private DOM, guarded). */
  private slot(): HTMLElement | null {
    const ribbon = (this.host.app.workspace as unknown as { leftRibbon?: { containerEl?: HTMLElement } }).leftRibbon;
    return ribbon?.containerEl?.querySelector<HTMLElement>(".side-dock-settings") ?? null;
  }
}

const STATUS_WORD: Record<PersonStatus["status"], string> = { active: "here", idle: "away", offline: "offline" };
const STATUS_ICON: Record<PersonStatus["status"], string> = {
  active: "circle-dot",
  idle: "moon",
  offline: "cloud-off"
};

function avatar(parent: HTMLElement, name: string, initial: string, color: string, status: PersonStatus["status"]) {
  const el = parent.createDiv({ cls: ["odd-people-avatar", `is-${status}`], text: initial });
  el.style.background = color;
  el.setAttr("data-name", name);
}
