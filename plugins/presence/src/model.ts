// What Odd Presence shows, from the relay's summary. Pure (tested): no Obsidian imports.

import {
  BADGE_ORDER,
  type ExplorerBadge,
  type ExplorerDecorations,
  type FilePresence,
  type PersonPresence,
  type PresenceSummary
} from "@oddsidian/shared";
import type { PersonStatus } from "@oddsidian/shared/identity";

export interface Who {
  name: string;
  initial: string;
  color: string;
}

export type WhoIs = (person: string) => Who;

export const CONFLICT_TIP = "Changed on 2 computers and not synced: one of you will have to redo their changes";

/** "looking at it", "unsynced changes", "offline, unsynced changes"… */
export function describeOnFile(f: FilePresence): string {
  const parts: string[] = [];
  if (f.viewing) parts.push("looking at it");
  if (f.dirty) parts.push(f.offline ? "offline, unsynced changes" : "unsynced changes");
  return parts.join(", ");
}

export function nameOf(who: Who, self: boolean): string {
  return self ? `${who.name} (you)` : who.name;
}

/** The avatar of one person on a file (or a collapsed folder). */
export function personBadge(f: FilePresence, who: Who): ExplorerBadge {
  return {
    key: `person:${f.person}`,
    kind: "avatar",
    text: who.initial,
    color: who.color,
    tooltip: `${nameOf(who, f.self)}: ${describeOnFile(f)}`,
    faded: !f.viewing && f.offline,
    dot: f.dirty,
    rollup: true
  };
}

export const CONFLICT_BADGE: ExplorerBadge = {
  key: "conflict",
  kind: "icon",
  icon: "triangle-alert",
  color: "var(--text-warning)",
  tooltip: CONFLICT_TIP,
  rollup: true
};

/** Avatars (and the conflict warning) in the file list, drawn by Odd Explorer. */
export function presenceDecorations(summary: PresenceSummary | null, whoIs: WhoIs): ExplorerDecorations {
  const badges = new Map<string, ExplorerBadge[]>();
  if (summary) {
    for (const [path, list] of summary.files)
      badges.set(
        path,
        list.map((f) => personBadge(f, whoIs(f.person)))
      );
    for (const path of summary.conflicts) badges.set(path, [...(badges.get(path) ?? []), CONFLICT_BADGE]);
  }
  return { order: BADGE_ORDER.presence, badges };
}

/** The lines of Odd Identity's people button menu. */
export function personStatuses(people: readonly PersonPresence[]): PersonStatus[] {
  return people.map((p) => {
    const status = p.active ? "active" : p.online ? "idle" : "offline";
    const unsynced = p.dirty.length ? `${p.dirty.length} file${p.dirty.length === 1 ? "" : "s"} not synced` : "";
    let detail = unsynced;
    if (p.active && p.viewing.length) {
      const more = p.viewing.length > 1 ? ` +${p.viewing.length - 1}` : "";
      detail = [`${baseName(p.viewing[0]!)}${more}`, unsynced].filter(Boolean).join(" · ");
    }
    return { person: p.person, self: p.self, status, detail, file: p.viewing[0] ?? p.dirty[0] ?? null };
  });
}

export function baseName(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}

/** "Ada", "Ada and Bo", "Ada, Bo and Cy". */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Who else has unsynced changes to a file, as a sentence subject: "Ada has", "Ada and Bo have",
 * "Your other computer has". `people` are profile ids, `me` this computer's profile.
 */
export function whoHas(people: readonly string[], me: string | null, whoIs: WhoIs): string {
  const names = people.map((p) => (p === me ? "your other computer" : whoIs(p).name));
  const subject = joinNames(names);
  const capital = subject.charAt(0).toUpperCase() + subject.slice(1);
  return `${capital} ${names.length === 1 ? "has" : "have"}`;
}

export function bannerText(people: readonly string[], me: string | null, whoIs: WhoIs): string {
  return (
    `${whoHas(people, me, whoIs)} changes to this note that aren't synced yet. ` +
    "If you change it too, one of you will have to redo their changes."
  );
}

export function firstChangeText(path: string, people: readonly string[], me: string | null, whoIs: WhoIs): string {
  const others = people.filter((p) => p !== me);
  const ask = others.length ? ` Ask ${joinNames(others.map((p) => whoIs(p).name))} to sync first.` : "";
  return (
    `Careful: ${whoHas(people, me, whoIs).replace(/ (has|have)$/, " also $1")} unsynced changes to ` +
    `“${baseName(path)}”. If you both change it, one of you will have to redo their changes.${ask}`
  );
}

/** Identifies "this warning situation": a new person → warn again. */
export function warningKey(path: string, people: readonly string[]): string {
  return `${path}\u0000${[...people].sort().join(",")}`;
}
