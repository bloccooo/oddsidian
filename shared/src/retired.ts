/**
 * Team plugins we stopped publishing (merged into another one, dropped, or work stopped), with a
 * short plain-language reason. Odd Manager hides them unless they're still pinned or installed
 * here, and then only offers to remove them. Add an entry when a plugin folder leaves the repo or
 * a plugin is put on hold (its folder may stay, like `odd-agent`).
 */
export const RETIRED_PLUGINS: Readonly<Record<string, string>> = {
  "odd-agent": "An unfinished test: work on it has stopped.",
  "odd-file-info": "Now part of Odd Files.",
  "odd-file-views": "Now part of Odd Files.",
  "odd-xlsx": "Now part of Odd Files."
};

export function retiredReason(id: string): string | undefined {
  return Object.hasOwn(RETIRED_PLUGINS, id) ? RETIRED_PLUGINS[id] : undefined;
}

/**
 * Which plugins the manager lists: everything pinned or published, except retired ones nobody
 * here still has (not pinned, not installed).
 */
export function listedPluginIds(
  pinned: Iterable<string>,
  published: Iterable<string>,
  installed: Iterable<string>
): string[] {
  const here = new Set([...pinned, ...installed]);
  const ids = new Set([...pinned, ...published]);
  for (const id of installed) if (retiredReason(id) !== undefined) ids.add(id);
  return [...ids].filter((id) => retiredReason(id) === undefined || here.has(id)).sort();
}
