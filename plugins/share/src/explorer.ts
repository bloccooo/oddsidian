import { BADGE_ORDER, type ExplorerBadge, type ExplorerDecorations } from "@oddsidian/shared";

const CLOUD: ExplorerBadge = {
  key: "share",
  kind: "icon",
  icon: "cloud",
  filled: true,
  color: "var(--interactive-accent)",
  tooltip: "Shared outside the team"
};

/** A small solid cloud after shared files and folders. Drawn by Odd Explorer. */
export function shareDecorations(paths: Iterable<string>): ExplorerDecorations {
  return { order: BADGE_ORDER.share, badges: new Map([...paths].map((p) => [p, [CLOUD]])) };
}
