// When do the / menu and the @ picker open? Pure, on the text of the line before the cursor.

export interface Trigger {
  /** Offset in the line of the "/" or "@". */
  start: number;
  /** What's typed after it. */
  query: string;
}

/** "/" at the start of a line or after a space, then up to 24 non-space characters ("a/b" doesn't count). */
export function slashTrigger(before: string): Trigger | null {
  const m = /(?:^|\s)\/([^\s/]{0,24})$/.exec(before);
  if (!m) return null;
  return { start: before.length - m[1]!.length - 1, query: m[1]! };
}

/**
 * "@" at the start of a word (not in name@domain.com), then a file name. Single spaces are
 * allowed ("@meeting notes"), two in a row or a leading space close it.
 */
export function mentionTrigger(before: string): Trigger | null {
  const m = /(?:^|[\s([{"'])@((?:[^\s@\][]+ ?)*)$/.exec(before);
  if (!m) return null;
  const query = m[1]!;
  if (query.length > 60) return null;
  return { start: before.length - query.length - 1, query };
}
