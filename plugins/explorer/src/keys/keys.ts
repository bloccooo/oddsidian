// Which shortcut a key press is, for the clicked row in the file list. Pure (tested).

export type RowAction = "rename" | "delete";

interface Keys {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Enter renames; ⌘⌫ / Ctrl+Backspace or Delete deletes. Anything else: nothing. */
export function rowAction(e: Keys): RowAction | null {
  if (e.shiftKey || e.altKey) return null;
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "Enter" && !mod) return "rename";
  if (e.key === "Backspace" && mod) return "delete";
  if (e.key === "Delete" && !mod) return "delete";
  return null;
}
