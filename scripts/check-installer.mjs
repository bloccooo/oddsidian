#!/usr/bin/env node
// Fails if install.sh's TEMPLATE_FILES list and the files in vault-template/ differ.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const templateDir = path.join(root, "vault-template");

const walk = (dir, rel = "") =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === ".DS_Store") return [];
    const r = rel ? `${rel}/${e.name}` : e.name;
    return e.isDirectory() ? walk(path.join(dir, e.name), r) : [r];
  });

const script = fs.readFileSync(path.join(root, "install.sh"), "utf8");
const block = /TEMPLATE_FILES="\n([\s\S]*?)\n"/.exec(script);
if (!block) throw new Error("TEMPLATE_FILES block not found in install.sh");
const listed = block[1]
  .split("\n")
  .map((l) => l.trim().split(/\s+/)[1])
  .filter(Boolean);

const actual = walk(templateDir);
const missing = actual.filter((f) => !listed.includes(f));
const extra = listed.filter((f) => !actual.includes(f));
if (missing.length || extra.length) {
  if (missing.length) console.error(`install.sh doesn't install: ${missing.join(", ")}`);
  if (extra.length) console.error(`install.sh lists files not in vault-template/: ${extra.join(", ")}`);
  process.exit(1);
}
console.log(`✓ install.sh covers all ${actual.length} vault-template files`);
