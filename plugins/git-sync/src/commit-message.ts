import { isCommentPath, isProfilePath, isSettingsPath, isSharePath } from "@oddsidian/shared";
import type { FileChange } from "./git/status";

const MAX_LENGTH = 72;
const MAX_LISTED = 3;

type Verb = "edit" | "add" | "delete" | "rename";
const ORDER: Verb[] = ["edit", "add", "delete", "rename"];

function verbOf(c: FileChange): Verb {
  switch (c.kind) {
    case "added":
    case "untracked":
      return "add";
    case "deleted":
      return "delete";
    case "renamed":
      return "rename";
    default:
      return "edit";
  }
}

/** "Lore/Characters.md" -> "Characters"; other files keep their extension. */
function displayName(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.endsWith(".md") ? base.slice(0, -3) : base;
}

function describe(c: FileChange): string {
  if (c.kind === "renamed" && c.from) return `${displayName(c.from)} → ${displayName(c.path)}`;
  return displayName(c.path);
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Top-level folders touched, for the "N files in Lore, Art" form. */
function foldersPhrase(changes: FileChange[]): string {
  const folders = [
    ...new Set(
      changes
        .map((c) => c.path.split("/"))
        .filter((p) => p.length > 1)
        .map((p) => p[0]!)
    )
  ];
  if (folders.length === 0) return "";
  if (folders.length <= 2) return ` in ${folders.join(", ")}`;
  return ` in ${folders.length} folders`;
}

/**
 * A readable default commit message from the list of changed files, e.g.
 * "Edit Characters, Lore; add Moodboard.png" or "Edit 12 files in Lore, Art; add 3".
 * Users can always edit it before sending.
 */
export function suggestCommitMessage(changes: FileChange[]): string {
  const content = changes.filter((c) => !isSettingsPath(c.path));
  const hidden = changes.filter((c) => isSettingsPath(c.path));
  const comments = hidden.some((c) => isCommentPath(c.path));
  const profiles = hidden.some((c) => isProfilePath(c.path));
  const shares = hidden.some((c) => isSharePath(c.path));
  const settings = hidden.some((c) => !isCommentPath(c.path) && !isProfilePath(c.path) && !isSharePath(c.path));
  if (changes.length === 0) return "edits";
  // e.g. "update comments, update vault settings".
  const extra = [
    comments ? "update comments" : "",
    profiles ? "update team profiles" : "",
    shares ? "update shares" : "",
    settings ? "update vault settings" : ""
  ]
    .filter(Boolean)
    .join(", ");
  if (content.length === 0) return capitalize(extra);

  const groups = new Map<Verb, FileChange[]>();
  for (const c of content) {
    const v = verbOf(c);
    groups.set(v, [...(groups.get(v) ?? []), c]);
  }
  const ordered = ORDER.filter((v) => groups.has(v)).map((v) => [v, groups.get(v)!] as const);
  const settingsSuffix = extra ? `; ${extra}` : "";

  // Short form: name every file.
  if (content.length <= MAX_LISTED) {
    const parts = ordered.map(([v, cs]) => `${v} ${cs.map(describe).join(", ")}`);
    const msg = capitalize(parts.join("; ")) + settingsSuffix;
    if (msg.length <= MAX_LENGTH) return msg;
  }

  // Count form: "Edit 12 files in Lore, Art; add 3".
  const parts = ordered.map(([v, cs], i) => {
    if (i > 0) return `${v} ${cs.length}`;
    return `${v} ${cs.length} file${cs.length === 1 ? "" : "s"}${foldersPhrase(content)}`;
  });
  return capitalize(parts.join("; ")) + settingsSuffix;
}
