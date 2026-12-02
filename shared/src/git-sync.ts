// What Odd Git Sync offers other plugins. Types only: no Obsidian imports.
//
// `oddGitRead(args)` runs a **read-only** git command in the vault (with Git Sync's git path
// setting), e.g. Odd Activity reading the history. Anything that could change the repository is
// refused. Git Sync calls `oddSyncStateChanged()` on every plugin after each status refresh
// (after a sync, a pull, a save…): check `rev-parse HEAD` then to spot new commits.

export const GIT_READ_METHOD = "oddGitRead";
export const SYNC_STATE_CHANGED = "oddSyncStateChanged";

export interface GitReadResult {
  /** 0 on success; 127 when git isn't installed/found. */
  code: number;
  stdout: string;
  stderr: string;
}

/** Subcommands `oddGitRead` accepts. */
export const GIT_READ_COMMANDS = ["log", "show", "rev-parse", "rev-list", "merge-base", "cat-file", "config"] as const;

/** True when `args` is a read-only git command `oddGitRead` may run. */
export function isReadOnlyGit(args: readonly string[]): boolean {
  const [cmd, ...rest] = args;
  if (!cmd || !(GIT_READ_COMMANDS as readonly string[]).includes(cmd)) return false;
  // `git config` only to read one value; `--output` would write a file.
  if (cmd === "config") return rest.length >= 1 && rest.length <= 2 && rest[0] === "--get";
  return !rest.some((a) => a === "--output" || a.startsWith("--output="));
}
