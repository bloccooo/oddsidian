import { BADGE_ORDER, type ExplorerBadge, type ExplorerDecorations, parentFolders } from "@oddsidian/shared";
import type { RepoState } from "./git/repo";
import { FILE_STATE_LABEL, type FileSyncState, localUnsynced } from "./file-state";

const MARK: Partial<Record<FileSyncState, string>> = {
  new: "A",
  changed: "M",
  unpushed: "↑",
  conflicted: "!"
};

/** Shown on collapsed folders containing any change to sync. */
const FOLDER_MARK: ExplorerBadge = {
  key: "git",
  kind: "text",
  text: "●",
  color: "var(--odd-git-folder)",
  tooltip: "Changes not synced inside"
};

/**
 * Unsynced files (coloured name + A/M/↑/! mark), the folders holding them (coloured name, ● when
 * collapsed) and teammates' changes to get (↓). Drawn by Odd Explorer; without it, nothing shows in the file list.
 */
export function gitDecorations(state: RepoState | null): ExplorerDecorations {
  const badges = new Map<string, ExplorerBadge[]>();
  const nameColors = new Map<string, string>();
  if (state) {
    const local = localUnsynced(state);
    for (const [path, s] of local) {
      const color = `var(--odd-git-${s})`;
      nameColors.set(path, color);
      for (const folder of parentFolders(path)) nameColors.set(folder, "var(--odd-git-folder)");
      badges.set(path, [
        { key: `git-${s}`, kind: "text", text: MARK[s] ?? "●", color, tooltip: label(s), rollup: FOLDER_MARK }
      ]);
    }
    for (const path of state.incoming) {
      if (local.has(path)) continue;
      badges.set(path, [
        { key: "git-incoming", kind: "text", text: "↓", color: "var(--odd-git-incoming)", tooltip: label("incoming") }
      ]);
    }
  }
  return { order: BADGE_ORDER.git, badges, nameColors };
}

function label(s: FileSyncState): string {
  return FILE_STATE_LABEL[s].replace(/^[^\p{L}]+/u, "");
}
