import { execFile } from "node:child_process";
import path from "node:path";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  /** Kill the process after this many ms (network ops). */
  timeoutMs?: number;
  /** Extra environment variables. */
  env?: Record<string, string>;
  /** Sent to git's standard input (e.g. a long list of paths). */
  input?: string;
}

/**
 * Obsidian launched from the Dock/Finder doesn't inherit the shell PATH, so Homebrew's
 * `git-lfs` (and sometimes `git`) can't be found. Add the usual install locations.
 */
function augmentedPath(): string {
  const current = process.env.PATH ?? "";
  if (process.platform === "win32") return current;
  const extra = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];
  const parts = current.split(path.delimiter).filter(Boolean);
  for (const p of extra) if (!parts.includes(p)) parts.push(p);
  return parts.join(path.delimiter);
}

/** Run git and never throw on a non-zero exit: callers inspect `code`. */
export function runGit(gitBinary: string, cwd: string, args: string[], opts: ExecOptions = {}): Promise<GitResult> {
  return new Promise((resolve) => {
    const child = execFile(
      gitBinary,
      args,
      {
        cwd,
        timeout: opts.timeoutMs ?? 60_000,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        env: {
          ...process.env,
          PATH: augmentedPath(),
          // Never block waiting for a username/password prompt nobody can see.
          GIT_TERMINAL_PROMPT: "0",
          // Stable, English output so we can recognise error messages.
          LC_ALL: "C",
          LANG: "C",
          ...opts.env
        }
      },
      (error, stdout, stderr) => {
        let code = 0;
        if (error) {
          const e = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean };
          if (e.code === "ENOENT") code = 127;
          else if (e.killed) code = 124;
          else code = typeof e.code === "number" ? e.code : 1;
        }
        resolve({ code, stdout: String(stdout), stderr: String(stderr) });
      }
    );
    // git may exit before reading everything (an error): that's reported through its exit code.
    child.stdin?.on("error", () => undefined);
    if (opts.input !== undefined) child.stdin?.end(opts.input);
  });
}
