#!/usr/bin/env node
// Runs the tests of the packages changed since the last commit (staged, unstaged and new
// files), plus every package that depends on them: a change to shared/ tests everything.
// Root config changes (dependencies, tsconfig) also test everything. CI still runs `pnpm test`.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT_CONFIG = ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.base.json"];

// -z: NUL-separated, paths unquoted. Renames list the new path, then the old one as its own entry.
const entries = execFileSync("git", ["status", "--porcelain=v1", "-z", "--untracked-files=all"], {
  cwd: root,
  encoding: "utf8"
})
  .split("\0")
  .filter(Boolean);
const paths = entries.map((e) => (/^[ MADRCU?!]{2} /.test(e) ? e.slice(3) : e));

let all = false;
const dirs = new Set();
for (const p of paths) {
  if (ROOT_CONFIG.includes(p)) all = true;
  const m = /^(plugins\/[^/]+|shared|relay)\//.exec(p);
  if (m && fs.existsSync(path.join(root, m[1], "package.json"))) dirs.add(m[1]);
}

let args;
if (all) {
  console.log("Root config changed: testing every package.");
  args = ["-r", "--if-present", "test"];
} else if (dirs.size) {
  console.log(`Changed: ${[...dirs].join(", ")} (plus packages that depend on them).`);
  args = [...[...dirs].flatMap((d) => ["--filter", `...{./${d}}`]), "--if-present", "test"];
} else {
  console.log("No package changed since the last commit: nothing to test.");
  process.exit(0);
}

const r = spawnSync("pnpm", args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
process.exit(r.status ?? 1);
