// Mentions in comment boxes: an "@" picker under the textarea, and name pills in messages.
// The textarea holds "@Ada Lovelace" (what people read); `encodeMentions` turns that into
// `<@ada-k3f9>` when the message is sent.
import { identityApi, personDisplay } from "@oddsidian/shared/identity";
import type { Person } from "@oddsidian/shared";
import { type App, prepareFuzzySearch } from "obsidian";
import { mentionQuery, splitMentions } from "./thread";

const MAX_SHOWN = 8;

/** Teammates that can be mentioned (everyone with a profile, me included). Empty without Odd Identity. */
export function mentionablePeople(app: App): Person[] {
  return identityApi(app)?.people() ?? [];
}

/**
 * Shows a list of teammates while "@name" is typed in `area`. ↑ ↓ to move, Enter or Tab to pick,
 * Esc to close. Attach it **before** `enterSends`, so Enter picks instead of sending.
 */
export function attachMentionPicker(app: App, area: HTMLTextAreaElement): void {
  let popup: HTMLElement | null = null;
  let matches: Person[] = [];
  let selected = 0;
  let start = -1;

  const close = () => {
    popup?.remove();
    popup = null;
    matches = [];
  };

  const pick = (p: Person) => {
    const caret = area.selectionStart;
    const insert = `@${p.name.trim()} `;
    area.value = area.value.slice(0, start) + insert + area.value.slice(caret);
    const pos = start + insert.length;
    area.setSelectionRange(pos, pos);
    close();
    area.dispatchEvent(new Event("input", { bubbles: true }));
    area.focus();
  };

  const draw = () => {
    if (!matches.length) return close();
    if (!popup) {
      popup = document.body.createDiv({ cls: "suggestion-container odd-mention-picker" });
      // Keep the focus in the textarea when clicking a name.
      popup.addEventListener("mousedown", (e) => e.preventDefault());
    }
    popup.empty();
    const list = popup.createDiv({ cls: "suggestion" });
    matches.forEach((p, i) => {
      const item = list.createDiv({ cls: "suggestion-item odd-mention-item" });
      item.toggleClass("is-selected", i === selected);
      const d = personDisplay(app, { id: p.id, name: p.name });
      const dot = item.createSpan({ cls: "odd-mention-item-dot", text: d.initial });
      dot.style.background = d.color;
      item.createSpan({ text: d.name });
      item.addEventListener("mousemove", () => {
        if (selected === i) return;
        selected = i;
        draw();
      });
      item.addEventListener("click", () => pick(p));
    });
    const r = area.getBoundingClientRect();
    popup.style.left = `${r.left}px`;
    popup.style.width = `${Math.max(180, Math.min(r.width, 280))}px`;
    // Below the box, or above it when there's no room.
    const h = popup.offsetHeight;
    popup.style.top = r.bottom + h + 8 < window.innerHeight ? `${r.bottom + 4}px` : `${Math.max(4, r.top - h - 4)}px`;
  };

  const update = () => {
    const people = mentionablePeople(app);
    const q = people.length ? mentionQuery(area.value.slice(0, area.selectionStart)) : null;
    if (!q || area.selectionStart !== area.selectionEnd) return close();
    start = q.start;
    const query = q.query.trim();
    if (!query) {
      matches = [...people].sort((a, b) => a.name.localeCompare(b.name));
    } else {
      const match = prepareFuzzySearch(query);
      matches = people
        .map((p) => ({ p, r: match(p.name) }))
        .filter((x) => x.r)
        .sort((a, b) => b.r!.score - a.r!.score)
        .map((x) => x.p);
    }
    matches = matches.slice(0, MAX_SHOWN);
    selected = Math.min(selected, Math.max(0, matches.length - 1));
    draw();
  };

  area.addEventListener(
    "keydown",
    (e) => {
      if (!popup || !matches.length || e.isComposing) return;
      const stop = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        stop();
        selected = (selected + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length;
        draw();
      } else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        stop();
        pick(matches[selected]!);
      } else if (e.key === "Escape") {
        stop();
        close();
      }
    },
    true
  );
  area.addEventListener("input", update);
  area.addEventListener("click", update);
  area.addEventListener("blur", () => window.setTimeout(close, 100));
}

/**
 * A message's text with mentions drawn as coloured name pills (current name, so renames follow).
 * `checked` marks the people who ticked ✓ on it.
 */
export function renderMessageText(app: App, el: HTMLElement, text: string, checked: string[] = []): void {
  for (const part of splitMentions(text)) {
    if ("text" in part) {
      el.appendText(part.text);
      continue;
    }
    const d = personDisplay(app, { id: part.mention });
    const pill = el.createSpan({ cls: "odd-mention", text: `@${d.name}` });
    pill.style.setProperty("--odd-mention-color", d.color);
    if (checked.includes(part.mention)) {
      pill.addClass("is-checked");
      pill.setAttr("aria-label", `${d.name} checked this`);
    }
  }
}
