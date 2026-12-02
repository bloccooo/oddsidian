// Readable usage-limit and error messages. No `obsidian` imports.

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const two = (n: number) => String(n).padStart(2, "0");

/** "at 15:40", "tomorrow at 09:00", "on Friday at 09:00" (local time). */
export function whenResets(resetsAt: Date, now: Date): string {
  const time = `${two(resetsAt.getHours())}:${two(resetsAt.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(resetsAt) - day(now)) / 86_400_000);
  if (days <= 0) return `at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  if (days < 7) return `on ${DAYS[resetsAt.getDay()]} at ${time}`;
  return `on ${resetsAt.getDate()}/${resetsAt.getMonth() + 1} at ${time}`;
}

/** `resetsAt` from Claude Code is in seconds (sometimes ms): normalise. */
export function resetDate(resetsAt: number | undefined): Date | null {
  if (!resetsAt || !Number.isFinite(resetsAt)) return null;
  return new Date(resetsAt < 1e12 ? resetsAt * 1000 : resetsAt);
}

export function limitMessage(resetsAt: number | undefined, now = new Date()): string {
  const when = resetDate(resetsAt);
  return when
    ? `You've used up your Claude allowance for now. It comes back ${whenResets(when, now)}.`
    : "You've used up your Claude allowance for now. Try again a bit later.";
}

/** Plain-language text for Claude Code's assistant-message error codes. */
export function errorMessage(code: string): string {
  switch (code) {
    case "authentication_failed":
    case "oauth_org_not_allowed":
      return "Claude Code isn't logged in on this computer.";
    case "billing_error":
    case "account_on_hold":
      return "There's a problem with the Claude account (billing or plan). Check it on claude.ai.";
    case "rate_limit":
      return "You've used up your Claude allowance for now. Try again a bit later.";
    case "overloaded":
    case "server_error":
      return "Claude is busy or having trouble right now. Try again in a minute.";
    case "max_output_tokens":
      return "The answer got too long and was cut off.";
    default:
      return "Something went wrong talking to Claude. Try again.";
  }
}
