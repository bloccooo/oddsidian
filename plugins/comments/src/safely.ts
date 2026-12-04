// Runs a comment action that writes files: a failure is shown in plain words (and logged),
// never lost silently.
import { Notice } from "obsidian";

const TRY_AGAIN = "Check that the vault folder isn't read-only, then try again.";

/** Runs `fn`; on failure shows `message` (plus what to do) and returns false. */
export async function safely(message: string, fn: () => Promise<void>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (e) {
    console.error("[odd-comments]", e);
    new Notice(`${message} ${TRY_AGAIN}`, 10_000);
    return false;
  }
}
