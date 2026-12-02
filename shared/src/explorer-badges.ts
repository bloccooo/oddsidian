// File list badges, coordinated by Odd Explorer (the only plugin touching the file list).
// Pure (tested): no Obsidian imports.
//
// A plugin that wants to show something next to file names in the file list:
// - has a public method `oddExplorerBadges(): ExplorerDecorations` (EXPLORER_BADGES_METHOD),
// - calls `callPlugins(app, EXPLORER_BADGES_CHANGED)` when its badges change.
// Odd Explorer then asks every enabled plugin again and redraws. Without Odd Explorer, nothing
// is shown (nothing breaks).

export const EXPLORER_BADGES_METHOD = "oddExplorerBadges";
export const EXPLORER_BADGES_CHANGED = "oddExplorerBadgesChanged";

/** Suggested `order` values, so badges always come in the same order. */
export const BADGE_ORDER = { git: 10, share: 20, presence: 30 } as const;

export interface ExplorerBadge {
  /** Identity of the badge: equal keys are shown once on a collapsed folder (e.g. a person id). */
  key: string;
  /** "text": a short mark (A, M, ↑); "icon": a Lucide icon; "avatar": a round initial. */
  kind: "text" | "icon" | "avatar";
  /** The mark (text) or the initial(s) (avatar). */
  text?: string;
  /** Lucide icon name (icon). */
  icon?: string;
  /** Icon drawn solid instead of as an outline. */
  filled?: boolean;
  /** CSS colour: of the mark/icon, or the avatar's background. */
  color?: string;
  tooltip?: string;
  /** Shown half transparent (idle, offline…). */
  faded?: boolean;
  /** Small dot on the badge (e.g. "has unsynced changes"). */
  dot?: boolean;
  /**
   * Also shown on every collapsed folder that contains the file: `true` = this badge, or the
   * badge to show there instead (e.g. a ● for any git change).
   */
  rollup?: boolean | ExplorerBadge;
}

export interface ExplorerDecorations {
  /** Position among the sources: lower first (see BADGE_ORDER). */
  order: number;
  /** Vault path → badges after its name (files and folders). */
  badges: Map<string, ExplorerBadge[]>;
  /** Vault path → CSS colour of the file name (files only). */
  nameColors?: Map<string, string>;
}

export interface MergedBadges {
  /** Badges of the item itself, sources in order. */
  own: Map<string, ExplorerBadge[]>;
  /** Folder path → rollup badges of everything inside (shown when the folder is collapsed). */
  rollup: Map<string, ExplorerBadge[]>;
  nameColors: Map<string, string>;
}

/** Merges every source into what Odd Explorer draws. */
export function mergeDecorations(sources: ExplorerDecorations[]): MergedBadges {
  const own = new Map<string, ExplorerBadge[]>();
  const rollup = new Map<string, ExplorerBadge[]>();
  const rollupKeys = new Map<string, Set<string>>();
  const nameColors = new Map<string, string>();
  for (const src of [...sources].sort((a, b) => a.order - b.order)) {
    for (const [path, badges] of src.badges) {
      if (!badges.length) continue;
      own.set(path, [...(own.get(path) ?? []), ...badges]);
      for (const fileBadge of badges) {
        if (!fileBadge.rollup) continue;
        const badge: ExplorerBadge = fileBadge.rollup === true ? fileBadge : fileBadge.rollup;
        for (const folder of parentFolders(path)) {
          let keys = rollupKeys.get(folder);
          if (!keys) rollupKeys.set(folder, (keys = new Set()));
          const key = `${src.order}\u0000${badge.key}`;
          if (keys.has(key)) {
            // Same person in two files: keep one badge, the most visible version of it.
            const list = rollup.get(folder)!;
            const i = list.findIndex((b) => sameKey(b, badge));
            if (i >= 0) list[i] = stronger(list[i]!, badge);
            continue;
          }
          keys.add(key);
          rollup.set(folder, [...(rollup.get(folder) ?? []), badge]);
        }
      }
    }
    for (const [path, color] of src.nameColors ?? []) if (!nameColors.has(path)) nameColors.set(path, color);
  }
  return { own, rollup, nameColors };
}

function sameKey(a: ExplorerBadge, b: ExplorerBadge): boolean {
  return a.key === b.key && a.kind === b.kind;
}

/** Not faded wins; a dot wins. */
function stronger(a: ExplorerBadge, b: ExplorerBadge): ExplorerBadge {
  if (a.faded === b.faded && a.dot === b.dot) return a;
  const faded = Boolean(a.faded) && Boolean(b.faded);
  const dot = Boolean(a.dot) || Boolean(b.dot);
  const base = !b.faded && a.faded ? b : a;
  return { ...base, faded, dot };
}

/** `a/b/c.md` → `a`, `a/b`. */
export function parentFolders(path: string): string[] {
  const parts = path.split("/");
  const out: string[] = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join("/"));
  return out;
}

/** Short stable text for "did anything change" checks. */
export function badgesSignature(badges: readonly ExplorerBadge[]): string {
  return JSON.stringify(
    badges.map((b) => [b.kind, b.key, b.text, b.icon, b.filled, b.color, b.tooltip, b.faded, b.dot])
  );
}
