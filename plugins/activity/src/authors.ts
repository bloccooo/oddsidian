// Who made a commit or wrote a message, as one key per person. Pure (tested).
import type { Person } from "@oddsidian/shared";

const NOREPLY = /^(?:\d+\+)?([^@]+)@users\.noreply\.(?:github\.com|[^@]+)$/i;

/**
 * A person key: their Odd Identity id when the commit email (or GitHub/Gitea no-reply address,
 * or exact name) matches a profile; otherwise `email:…` / `name:…`.
 */
export function commitAuthor(people: readonly Person[], email: string, name: string): string {
  const e = email.trim().toLowerCase();
  if (e) {
    const byEmail = people.find((p) => p.email.trim().toLowerCase() === e);
    if (byEmail) return byEmail.id;
    const account = NOREPLY.exec(e)?.[1];
    const byAccount = account ? people.find((p) => p.github.trim().toLowerCase() === account) : undefined;
    if (byAccount) return byAccount.id;
  }
  const n = name.trim().toLowerCase();
  const byName = n ? people.find((p) => p.name.trim().toLowerCase() === n) : undefined;
  if (byName) return byName.id;
  return e ? `email:${e}` : `name:${name.trim()}`;
}

/** Same keys for comment messages: the profile id they were signed with, else by name. */
export function messageAuthor(people: readonly Person[], m: { author: string; authorId?: string }): string {
  if (m.authorId) return m.authorId;
  const n = m.author.trim().toLowerCase();
  const byName = n ? people.find((p) => p.name.trim().toLowerCase() === n) : undefined;
  return byName ? byName.id : `name:${m.author.trim()}`;
}
