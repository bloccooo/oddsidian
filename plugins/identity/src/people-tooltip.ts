// The people button's tooltip: who is here, away or offline, named after how their avatar looks
// (so people learn that faded = away). Pure (tested): no Obsidian imports.

import type { PersonStatus } from "@oddsidian/shared/identity";

const GROUPS: { status: PersonStatus["status"]; label: string }[] = [
  { status: "active", label: "Here" },
  { status: "idle", label: "Away (faded)" },
  { status: "offline", label: "Offline (grey)" }
];

/**
 * One line per group that has someone, you first among those here. `others` are the teammates
 * Odd Presence reports (yourself excluded), `nameOf` turns a profile id into a name, `connection`
 * is said when nobody else is around (it explains why, e.g. "Paste the team token.").
 */
export function peopleTooltip(
  me: string,
  others: readonly Pick<PersonStatus, "person" | "status">[],
  nameOf: (person: string) => string,
  connection: string | null
): string {
  if (connection === null) return `You (${me})`;
  const names = new Map(GROUPS.map((g) => [g.status, [] as string[]]));
  names.get("active")!.push(`${me} (you)`);
  for (const p of others) names.get(p.status)!.push(nameOf(p.person));
  const lines = GROUPS.filter((g) => names.get(g.status)!.length).map(
    (g) => `${g.label}: ${names.get(g.status)!.join(", ")}`
  );
  if (!others.length) lines.push(`Nobody else here. ${connection}`);
  return lines.join("\n");
}
