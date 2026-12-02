// What Claude may do on its own, what it must ask for, and what it can never do. No `obsidian`
// imports: unit-tested.
//
// - Reading, searching and editing files in the vault: allowed without asking.
// - Shell commands: the user approves each one (or always allows it on this computer).
// - git: `status`, `diff`, `log` and `show` are fine; anything else is refused outright, because
//   syncing is the Sync button's job. Files inside `.git/` and `.obsidian/` can't be edited.
// - Nothing outside the vault, ever: reading, searching or editing a file outside it is refused, and
//   so is a shell command that names a path outside it (`/etc`, `~`, `../other`, `cd` alone).
//   Claude Code's own sandbox fences the commands too (see session.ts); this is the first line.
import fs from "node:fs";
import path from "node:path";

export type Decision = { kind: "allow" } | { kind: "deny"; message: string } | { kind: "ask" };

/** Tools that change files. */
export const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
/** Tools that run shell commands. */
export const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
/** Tools that only look at things (or are Claude's own bookkeeping): never worth a question. */
const QUIET_TOOLS = new Set([
  "Read",
  "Glob",
  "Grep",
  "LS",
  "WebSearch",
  "WebFetch",
  "TodoWrite",
  "Task",
  "Agent",
  "BashOutput",
  "KillShell",
  "KillBash"
]);

/** git subcommands that only read. */
const GIT_READ_ONLY = new Set(["status", "diff", "log", "show"]);
/** Folders of the vault Claude must not edit (top level). */
const PROTECTED_DIRS = [".git", ".obsidian"];

export const GIT_DENIED_MESSAGE =
  "git is read-only here: only `git status`, `git diff`, `git log` and `git show` are allowed. " +
  "Don't commit, pull, push, stash, reset or checkout: the user syncs the vault with the Sync button.";

/** The file a tool call wants to change, if any. */
export function editedPath(toolName: string, input: Record<string, unknown>): string | null {
  if (!EDIT_TOOLS.has(toolName)) return null;
  const p = input.file_path ?? input.notebook_path;
  return typeof p === "string" && p ? p : null;
}

/** `file` relative to the vault, or null when it's outside. */
export function vaultRelative(vaultRoot: string, file: string): string | null {
  const abs = path.resolve(vaultRoot, file);
  const rel = path.relative(vaultRoot, abs);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join("/");
}

export const OUTSIDE_MESSAGE =
  "Only files inside this vault can be used from this chat. Nothing outside the vault can be read, " +
  "searched, changed or run.";

/** Shell paths that point nowhere real and are always fine. */
const HARMLESS_PATHS = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin", "/dev/tty"]);

/** Where `p` really is: links followed for the part of it that exists. */
function realPath(p: string): string {
  let head = p;
  const tail: string[] = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(head), ...tail.reverse());
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return p;
      tail.push(path.basename(head));
      head = parent;
    }
  }
}

/** True when `p` (absolute, or relative to the vault) is the vault or inside it, links followed. */
export function insideVault(vaultRoot: string, p: string): boolean {
  if (p.startsWith("~")) return false;
  const abs = path.resolve(vaultRoot, p);
  if (abs === path.resolve(vaultRoot)) return true;
  if (vaultRelative(vaultRoot, abs) === null) return false;
  const root = realPath(path.resolve(vaultRoot));
  const real = realPath(abs);
  return real === root || vaultRelative(root, real) !== null;
}

/** The paths a file tool call points at (file, search folder, absolute glob pattern). */
export function toolPaths(toolName: string, input: Record<string, unknown>): string[] {
  const keys = ["file_path", "notebook_path", "path"];
  if (toolName === "Glob") keys.push("pattern");
  const out: string[] = [];
  for (const key of keys) {
    const v = input[key];
    if (typeof v !== "string" || !v) continue;
    if (key === "pattern") {
      // Only the fixed part of a glob says where it looks: `/Users/*/x` → `/Users`.
      if (!path.isAbsolute(v) && !v.startsWith("~") && !v.split(/[\\/]/).includes("..")) continue;
      const fixed = v.split(/[*?[{]/)[0]!;
      out.push(fixed.endsWith("/") || fixed === "" ? fixed || "/" : path.dirname(fixed));
    } else out.push(v);
  }
  return out;
}

/**
 * Path-looking pieces of a shell line: anything starting with `/` or `~`, or holding a `..` step,
 * that follows the line start, a space, a quote, `=`, `(`, `,`, `<` or `>`. The whole text is
 * scanned, quotes included, so `bash -c "cat /etc/x"` and `python -c 'open("/etc/x")'` count too.
 * (`https://…` doesn't: `:` isn't a lead-in.)
 */
const PATH_PIECE = /(?:^|[\s'"=(,<>`])((?:\/|~|\.\.(?=[\\/]|$|[\s'"),;|&]))[^\s'"),;|&`]*)/g;
const DOTDOT_PIECE = /(?:^|[\s'"=(,<>`])([^\s'"),;|&`/~]+\/[^\s'"),;|&`]*\.\.[^\s'"),;|&`]*)/g;

/** The bits of a shell line that point outside the vault (`/etc/hosts`, `~/x`, `../y`, `$HOME`). */
export function outsidePathsInCommand(line: string, vaultRoot: string): string[] {
  const found: string[] = [];
  if (/\$\{?(HOME|USERPROFILE|TMPDIR|OLDPWD)\b/.test(line)) found.push("$HOME");
  for (const raw of splitCommands(line)) {
    const words = unwrap(raw);
    const program = words[0] ? path.basename(words[0]) : "";
    // `cd` alone goes home; `cd -` goes back to wherever the shell was before.
    if ((program === "cd" || program === "pushd") && (words.length === 1 || words[1] === "-")) found.push("cd");
  }
  for (const re of [PATH_PIECE, DOTDOT_PIECE]) {
    for (const m of line.matchAll(re)) {
      const piece = m[1]!;
      if (HARMLESS_PATHS.has(piece) || insideVault(vaultRoot, piece)) continue;
      found.push(piece);
    }
  }
  return found;
}

/**
 * Rules that hold whatever the user's own Claude Code settings say (run as a PreToolUse hook, so
 * even an "allow" rule in ~/.claude/settings.json can't get around them).
 */
export function hardRule(toolName: string, input: Record<string, unknown>, vaultRoot: string): Decision | null {
  if (toolPaths(toolName, input).some((p) => !insideVault(vaultRoot, p))) {
    return { kind: "deny", message: OUTSIDE_MESSAGE };
  }
  const file = editedPath(toolName, input);
  if (file) {
    const rel = vaultRelative(vaultRoot, file);
    const top = rel?.split("/")[0];
    if (top && PROTECTED_DIRS.includes(top)) {
      return {
        kind: "deny",
        message: `Files inside ${top}/ can't be changed from this chat (${top === ".git" ? "git's own data" : "Obsidian's settings"}).`
      };
    }
  }
  if (SHELL_TOOLS.has(toolName) && typeof input.command === "string") {
    if (gitViolation(input.command)) return { kind: "deny", message: GIT_DENIED_MESSAGE };
    const outside = outsidePathsInCommand(input.command, vaultRoot);
    if (outside.length > 0) {
      return { kind: "deny", message: `${OUTSIDE_MESSAGE} This command points outside it: ${outside[0]}` };
    }
  }
  return null;
}

/** Everything else, once the hard rules passed (used for Claude Code's permission questions). */
export function decide(
  toolName: string,
  input: Record<string, unknown>,
  ctx: { vaultRoot: string; alwaysAllowed: readonly string[] }
): Decision {
  const hard = hardRule(toolName, input, ctx.vaultRoot);
  if (hard) return hard;
  if (SHELL_TOOLS.has(toolName)) {
    const command = typeof input.command === "string" ? input.command.trim() : "";
    return ctx.alwaysAllowed.includes(command) ? { kind: "allow" } : { kind: "ask" };
  }
  if (EDIT_TOOLS.has(toolName) || QUIET_TOOLS.has(toolName)) return { kind: "allow" };
  return { kind: "ask" };
}

// ------------------------------------------------------------------ shell command parsing

/** Wrappers that run the rest of the line as a command. */
const WRAPPERS = new Set(["sudo", "command", "exec", "time", "nohup", "env", "xargs", "nice", "builtin"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
/** git options that take a separate value (`git -C dir status`). */
const GIT_OPTS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);

/**
 * The simple commands of a shell line: split on `&&`, `||`, `;`, `|`, `&`, newlines, `$(`, backticks
 * and parentheses. Quotes are kept together, so `echo "a; b"` stays one command.
 */
export function splitCommands(line: string): string[][] {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  let inWord = false;
  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === "'" || ch === '"') {
      const close = line.indexOf(ch, i + 1);
      const end = close === -1 ? line.length : close;
      word += line.slice(i + 1, end);
      inWord = true;
      i = end;
    } else if (ch === "\\" && i + 1 < line.length) {
      word += line[i + 1];
      inWord = true;
      i++;
    } else if (/\s/.test(ch) && ch !== "\n") {
      endWord();
    } else if ("\n;&|()`".includes(ch)) {
      endCommand();
    } else if (ch === "$" && line[i + 1] === "(") {
      endCommand();
      i++;
    } else {
      word += ch;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}

/** The command run by `words`, without env assignments and wrappers like `sudo` or `env`. */
function unwrap(words: string[]): string[] {
  let i = 0;
  while (i < words.length) {
    const w = words[i]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) i++;
    else if (WRAPPERS.has(path.basename(w))) {
      i++;
      while (i < words.length && words[i]!.startsWith("-")) i++;
    } else break;
  }
  return words.slice(i);
}

/** True when the line runs a git command other than status/diff/log/show (also inside `sh -c "…"`). */
export function gitViolation(line: string, depth = 0): boolean {
  for (const raw of splitCommands(line)) {
    const words = unwrap(raw);
    const program = words[0] ? path.basename(words[0]).replace(/\.exe$/i, "") : "";
    if (program === "git") {
      let i = 1;
      while (i < words.length && words[i]!.startsWith("-")) {
        i += GIT_OPTS_WITH_VALUE.has(words[i]!) ? 2 : 1;
      }
      const sub = words[i];
      if (!sub || !GIT_READ_ONLY.has(sub)) return true;
    } else if (depth < 3) {
      // `bash -c "git push"`, `eval "git push"`: check the inner line (a few levels deep at most).
      let inner: string | undefined;
      if (program === "eval") inner = words.slice(1).join(" ");
      else if (SHELLS.has(program)) {
        const flag = words.findIndex((w, n) => n > 0 && /^-[a-z]*c[a-z]*$/.test(w));
        if (flag > 0) inner = words[flag + 1];
      }
      if (inner && gitViolation(inner, depth + 1)) return true;
    }
  }
  return false;
}
