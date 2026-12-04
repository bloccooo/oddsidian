#!/usr/bin/env node
// Fails if the Obsidian version the suite targets isn't the same everywhere.
// Source of truth: TESTED_OBSIDIAN_VERSION in shared/src/obsidian-version.ts. It must match
// every plugin's manifest minAppVersion and the README; the Obsidian types (pnpm catalog)
// must not be newer than it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const compare = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
};

const tested = /TESTED_OBSIDIAN_VERSION = "([\d.]+)"/.exec(read("shared/src/obsidian-version.ts"))?.[1];
if (!tested) throw new Error("TESTED_OBSIDIAN_VERSION not found in shared/src/obsidian-version.ts");

const errors = [];

for (const dir of fs.readdirSync(path.join(root, "plugins"))) {
  const file = `plugins/${dir}/manifest.json`;
  if (!fs.existsSync(path.join(root, file))) continue;
  const { minAppVersion } = JSON.parse(read(file));
  if (minAppVersion !== tested) errors.push(`${file}: minAppVersion is ${minAppVersion}, expected ${tested}`);
}

if (!read("README.md").includes(`Obsidian ${tested}`)) errors.push(`README.md doesn't mention "Obsidian ${tested}"`);

const types = /^catalog:\s*\n(?:\s+.*\n)*?\s+obsidian:\s*([\d.]+)/m.exec(read("pnpm-workspace.yaml"))?.[1];
if (!types) errors.push("pnpm-workspace.yaml: no `obsidian` entry in the catalog");
else if (compare(types, tested) > 0) errors.push(`Obsidian types ${types} are newer than the tested app ${tested}`);

for (const file of [
  "shared/package.json",
  ...fs.readdirSync(path.join(root, "plugins")).map((d) => `plugins/${d}/package.json`)
]) {
  if (!fs.existsSync(path.join(root, file))) continue;
  const pkg = JSON.parse(read(file));
  const v = pkg.devDependencies?.obsidian ?? pkg.dependencies?.obsidian;
  if (v && v !== "catalog:") errors.push(`${file}: use "obsidian": "catalog:" (found ${v})`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
