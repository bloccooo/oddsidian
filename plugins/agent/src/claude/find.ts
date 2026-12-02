// Finds the `claude` program each teammate installed, and checks it's recent enough and logged in.
// No `obsidian` imports.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Oldest Claude Code the SDK we bundle can drive. */
export const MIN_VERSION = "2.1.326";

export type ClaudeStatus =
  | { kind: "checking" }
  | { kind: "missing" }
  | { kind: "old"; version: string }
  | { kind: "logged-out"; path: string; version: string }
  | { kind: "ready"; path: string; version: string };

/** "2.1.334 (Claude Code)" → [2, 1, 334]. */
export function parseVersion(output: string): number[] | null {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(output);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function atLeast(version: number[], min: string): boolean {
  const want = parseVersion(min) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const a = version[i] ?? 0;
    const b = want[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}

/** Usual install places, for when Obsidian was started from the Dock and has a bare PATH. */
export function extraDirs(platform: NodeJS.Platform, home: string): string[] {
  if (platform === "win32") {
    return [path.join(home, ".local", "bin"), path.join(home, "AppData", "Roaming", "npm")];
  }
  return [
    path.join(home, ".local", "bin"),
    path.join(home, ".claude", "local"),
    path.join(home, ".npm-global", "bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".volta", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin"
  ];
}

/** PATH with the usual install places added (also given to Claude Code for its own commands). */
export function augmentedPath(current: string, platform: NodeJS.Platform, home: string): string {
  const sep = platform === "win32" ? ";" : ":";
  const parts = current.split(sep).filter(Boolean);
  for (const dir of extraDirs(platform, home)) if (!parts.includes(dir)) parts.push(dir);
  return parts.join(sep);
}

/** Every place `claude` could be, in order. */
export function candidates(pathVar: string, platform: NodeJS.Platform): string[] {
  const sep = platform === "win32" ? ";" : ":";
  const names = platform === "win32" ? ["claude.exe", "claude.cmd"] : ["claude"];
  return pathVar
    .split(sep)
    .filter(Boolean)
    .flatMap((dir) => names.map((n) => path.join(dir, n)));
}

export function claudeEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (typeof v === "string") env[k] = v;
  env.PATH = augmentedPath(process.env.PATH ?? "", process.platform, os.homedir());
  return env;
}

function run(file: string, args: string[], timeoutMs = 15_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: timeoutMs, windowsHide: true, env: claudeEnv(), maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error
          ? typeof (error as { code?: unknown }).code === "number"
            ? Number((error as { code: number }).code)
            : 1
          : 0;
        resolve({ code, out: `${String(stdout)}\n${String(stderr)}` });
      }
    );
  });
}

const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

/** Path to `claude`, or null. `override` = a path the user typed in the settings. */
export async function findClaude(override = ""): Promise<string | null> {
  if (override.trim()) return isFile(override.trim()) ? override.trim() : null;
  const found = candidates(claudeEnv().PATH ?? "", process.platform).find(isFile);
  if (found) return found;
  // Last try: ask the user's login shell, which knows their real PATH (nvm, asdf…).
  if (process.platform !== "win32") {
    const shell = process.env.SHELL || "/bin/zsh";
    const { code, out } = await run(shell, ["-lic", "command -v claude"], 8000);
    const line = out
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.startsWith("/") && l.endsWith("claude"));
    if (code === 0 && line && isFile(line)) return line;
  }
  return null;
}

/** Looks for Claude Code, its version and whether someone is logged in. */
export async function checkClaude(override = ""): Promise<ClaudeStatus> {
  const file = await findClaude(override);
  if (!file) return { kind: "missing" };
  const { out } = await run(file, ["--version"]);
  const v = parseVersion(out);
  if (!v) return { kind: "missing" };
  const version = v.join(".");
  if (!atLeast(v, MIN_VERSION)) return { kind: "old", version };
  // Best effort: older or newer Claude Code may answer differently; a real login problem also
  // shows up as soon as a message is sent.
  const auth = await run(file, ["auth", "status"]);
  if (loggedOut(auth.code, auth.out)) return { kind: "logged-out", path: file, version };
  return { kind: "ready", path: file, version };
}

/** Reads `claude auth status`: only a clear "not logged in" counts. */
export function loggedOut(code: number, out: string): boolean {
  if (/"loggedIn"\s*:\s*false/.test(out)) return true;
  return code !== 0 && /not logged in|logged out|please log in|run.*\/login/i.test(out);
}
