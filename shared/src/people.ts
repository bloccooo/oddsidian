// Team profiles ("Odd Identity"). Pure (tested): no Obsidian imports.
//
// Each person has one small file `.people/<id>.json` in the vault, synced with git like
// everything else, so every teammate sees the same name, initial and colour. Which profile is
// "me" is remembered per device (Odd Identity keeps it in local storage).

export const PEOPLE_DIR = ".people";

export interface Person {
  /** Stable id, also the file name: `ada-k3f9`. Never changes, even when the name does. */
  id: string;
  name: string;
  /** One or two letters shown in the avatar. Empty = first letter of the name. */
  initial: string;
  /** CSS colour (`#rrggbb`) of the avatar. */
  color: string;
  email: string;
  /** GitHub (or Gitea) account name, without the @. */
  github: string;
}

/** Calm colours that keep white text readable, the default choices for avatars. */
export const PERSON_COLORS = [
  "#e5484d",
  "#e5762e",
  "#c89400",
  "#46a758",
  "#12a594",
  "#0090ff",
  "#3e63dd",
  "#8e4ec6",
  "#d6409f",
  "#8d8d86"
] as const;

export const PERSON_ID_PATTERN = "[a-z0-9][a-z0-9-]{0,39}";

/** A readable id that isn't taken yet: a slug of the name plus 4 random characters. */
export function newPersonId(name: string, taken: (id: string) => boolean, random: () => number = Math.random): string {
  const slug =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24)
      .replace(/-+$/, "") || "person";
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  for (;;) {
    let tail = "";
    for (let i = 0; i < 4; i++) tail += chars[Math.floor(random() * chars.length)];
    const id = `${slug}-${tail}`;
    if (!taken(id)) return id;
  }
}

export function personPath(id: string): string {
  return `${PEOPLE_DIR}/${id}.json`;
}

/** `.people/ada-k3f9.json` → `ada-k3f9`; anything else → null. */
export function parsePersonPath(path: string): string | null {
  const m = new RegExp(`^${PEOPLE_DIR}/(${PERSON_ID_PATTERN})\\.json$`).exec(path);
  return m ? m[1]! : null;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Reads a profile file; null if it isn't one. */
export function parsePerson(text: string, fallbackId?: string): Person | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && new RegExp(`^${PERSON_ID_PATTERN}$`).test(r.id) ? r.id : fallbackId;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!id || !name) return null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    id,
    name,
    initial: str(r.initial).slice(0, 2),
    color: typeof r.color === "string" && HEX.test(r.color) ? r.color.toLowerCase() : colorFor(name),
    email: str(r.email),
    github: str(r.github).replace(/^@/, "")
  };
}

/** Stable key order, so git diffs stay readable. */
export function serializePerson(p: Person): string {
  const out = {
    id: p.id,
    name: p.name.trim(),
    initial: p.initial.trim().slice(0, 2),
    color: p.color,
    email: p.email.trim(),
    github: p.github.trim().replace(/^@/, "")
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** The letters in the avatar: the chosen initial, else the first letter of the name. */
export function initialOf(p: { name: string; initial?: string }): string {
  const own = p.initial?.trim();
  if (own) return own.slice(0, 2).toUpperCase();
  const first = Array.from(p.name.trim())[0];
  return first ? first.toUpperCase() : "?";
}

/** A colour from the palette derived from a name: the same name always gets the same colour. */
export function colorFor(name: string): string {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length]!;
}

/**
 * The profile behind a stored author: by id first (survives renames), else by name
 * (comments written before profiles existed), case-insensitive.
 */
export function findPerson(people: readonly Person[], ref: { id?: string; name?: string }): Person | null {
  if (ref.id) {
    const byId = people.find((p) => p.id === ref.id);
    if (byId) return byId;
  }
  const name = ref.name?.trim().toLowerCase();
  if (!name) return null;
  return people.find((p) => p.name.toLowerCase() === name) ?? null;
}

/** What to show for an author: their profile if there is one, else what was stored. */
export interface PersonDisplay {
  name: string;
  initial: string;
  color: string;
  person: Person | null;
}

export function displayFor(people: readonly Person[], ref: { id?: string; name?: string }): PersonDisplay {
  const person = findPerson(people, ref);
  if (person) return { name: person.name, initial: initialOf(person), color: person.color, person };
  const name = ref.name?.trim() || "Someone";
  return { name, initial: initialOf({ name }), color: colorFor(name), person: null };
}
