import type { VaultStatus } from "@oddsidian/shared";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import type { VaultConfig } from "./config";

export type { VaultStatus };

type Git = (args: string[], cwd?: string) => Promise<string>;

/** Runs git without prompts; the read token goes in through the environment, never the config. */
export function gitRunner(gitToken: string): Git {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" };
  if (gitToken) {
    // Gitea takes any user name with a token as the password.
    const basic = Buffer.from(`oddsidian:${gitToken}`).toString("base64");
    Object.assign(env, {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`
    });
  }
  return (args, cwd) =>
    new Promise((resolve, reject) => {
      execFile("git", args, { cwd, env, timeout: 15 * 60_000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err) reject(new Error(`git ${args[0]} failed: ${(stderr || err.message).trim()}`));
        else resolve(stdout);
      });
    });
}

/**
 * The relay's own read-only clone of one vault (`<dataDir>/vaults/<name>`). It is never
 * pushed, so pulls just reset to the remote branch. One pull runs at a time; asking again
 * while it runs schedules exactly one more pull afterwards (a push may have landed meanwhile).
 */
export class VaultMirror {
  readonly dir: string;
  private readonly git: Git;
  private state: Omit<VaultStatus, "syncing">;
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    readonly config: VaultConfig,
    vaultsDir: string,
    git: Git = gitRunner(config.gitToken)
  ) {
    this.dir = path.join(vaultsDir, config.name);
    this.git = git;
    this.state = { name: config.name, branch: config.branch, head: null, pulledAt: null, error: null };
  }

  /** Paths of every file of the served commit (tracked files of the clone), or null before the first clone. */
  async listFiles(): Promise<string[] | null> {
    if (!this.state.head) return null;
    const out = await this.git(["ls-files", "-z"], this.dir);
    return out.split("\0").filter(Boolean);
  }

  status(): VaultStatus {
    return { ...this.state, syncing: this.running !== null };
  }

  /** Pulls now (or right after the running pull). Resolves when the vault is up to date. */
  sync(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.pullOnce();
        } while (this.again);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async pullOnce(): Promise<void> {
    try {
      if (await exists(path.join(this.dir, ".git"))) {
        await this.git(["fetch", "--quiet", "origin", this.config.branch], this.dir);
        await this.git(["reset", "--quiet", "--hard", "FETCH_HEAD"], this.dir);
        await this.git(["clean", "--quiet", "-fd"], this.dir);
      } else {
        // Clone next to the target, then move it in: a half-finished clone never looks valid.
        const tmp = `${this.dir}.cloning`;
        await fs.rm(tmp, { recursive: true, force: true });
        await fs.mkdir(path.dirname(this.dir), { recursive: true });
        await this.git([
          "clone",
          "--quiet",
          "--single-branch",
          "--branch",
          this.config.branch,
          "--",
          this.config.repo,
          tmp
        ]);
        await fs.rm(this.dir, { recursive: true, force: true });
        await fs.rename(tmp, this.dir);
      }
      if (await usesLfs(this.dir)) await this.git(["lfs", "pull"], this.dir);
      const head = (await this.git(["rev-parse", "HEAD"], this.dir)).trim();
      this.state = { ...this.state, head, pulledAt: new Date().toISOString(), error: null };
    } catch (err) {
      const message = redact(err instanceof Error ? err.message : String(err), this.config.gitToken);
      console.error(`vault ${this.config.name}: ${message}`);
      this.state = { ...this.state, error: message };
    }
  }
}

async function exists(p: string): Promise<boolean> {
  return fs.stat(p).then(
    () => true,
    () => false
  );
}

async function usesLfs(dir: string): Promise<boolean> {
  const attrs = await fs.readFile(path.join(dir, ".gitattributes"), "utf8").catch(() => "");
  return attrs.includes("filter=lfs");
}

function redact(message: string, token: string): string {
  return token ? message.split(token).join("***") : message;
}
