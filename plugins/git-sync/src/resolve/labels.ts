// Plain-language text for the resolver. Pure.
import type { ConflictedFile, Resolution } from "../git/conflicts";
import type { SessionFile } from "./session";

export interface ChoiceOption {
  choice: Resolution;
  label: string;
  hint: string;
}

function who(f: Pick<ConflictedFile, "teammate">): string {
  return f.teammate.trim() || "your teammate";
}

/** "Ada's" (or "your teammate's"). */
export function theirsLabel(f: Pick<ConflictedFile, "teammate">): string {
  return `${who(f)}'s`;
}

/** One sentence: what happened to this file. */
export function explain(f: ConflictedFile): string {
  const t = who(f);
  if (!f.ours) return `You deleted this file, and ${t} changed it.`;
  if (!f.theirs) return `${capitalize(t)} deleted this file, and you changed it.`;
  if (!f.base) return `You and ${t} both created a file with this name.`;
  return `You and ${t} both changed this file.`;
}

/** The buttons for this file, in order. */
export function options(f: ConflictedFile): ChoiceOption[] {
  const t = who(f);
  if (!f.ours) {
    return [
      { choice: { pick: "theirs" }, label: "Keep the file", hint: `With ${t}'s changes.` },
      { choice: { pick: "ours" }, label: "Delete it", hint: "As you did." }
    ];
  }
  if (!f.theirs) {
    return [
      { choice: { pick: "ours" }, label: "Keep the file", hint: "With your changes." },
      { choice: { pick: "theirs" }, label: "Delete it", hint: `As ${t} did.` }
    ];
  }
  return [
    { choice: { pick: "ours" }, label: "Keep mine", hint: `${capitalize(t)}'s changes to this file are dropped.` },
    { choice: { pick: "theirs" }, label: `Keep ${t}'s`, hint: "Your changes to this file are dropped." },
    {
      choice: { pick: "both" },
      label: "Keep both",
      hint: `Yours stays here; ${t}'s is saved next to it as a copy.`
    }
  ];
}

/** Short status for the file list: "Keeping yours", "Needs a look"… */
export function choiceSummary(f: SessionFile): string {
  const c = f.choice;
  if (!c) return f.recheck ? "Needs another look" : "Needs a look";
  const t = who(f);
  switch (c.pick) {
    case "ours":
      return f.ours ? "Keeping yours" : "Deleting it";
    case "theirs":
      return f.theirs ? `Keeping ${t}'s` : "Deleting it";
    case "both":
      return "Keeping both";
    case "custom":
      return "Keeping a combined version";
  }
}

/** Why a file whose choice was reset needs another look, or null. */
export function recheckText(f: SessionFile): string | null {
  const t = who(f);
  switch (f.recheck) {
    case "you":
      return "You changed this file after choosing. Please choose again.";
    case "teammate":
      return `${capitalize(t)} changed this file again in the meantime. Please choose again.`;
    case "new":
      return `${capitalize(t)} changed this file in the meantime too. Please choose.`;
    default:
      return null;
  }
}

/** "2 of 3 files left" / "All files chosen". */
export function progressText(left: number, total: number): string {
  if (left === 0) return total === 1 ? "File chosen" : "All files chosen";
  return `${left} of ${total} file${total === 1 ? "" : "s"} left`;
}

function capitalize(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}
