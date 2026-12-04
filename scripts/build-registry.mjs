#!/usr/bin/env node
// Writes registry.json: every published plugin version, from the repo's git tags.
//
//   node scripts/build-registry.mjs [out.json] [remote]      # defaults: registry.json, origin
//
// CI runs it after publishing new releases and attaches the file to the fixed `registry` release,
// where the relay and Odd Manager read it. Tags come from git itself (`git ls-remote`), which is
// always up to date, unlike GitHub's release list. `gh release create` only makes the tag once the
// release is published with its files, so a `<plugin-id>-<version>` tag means "ready to install".
// Same code as the relay: shared/src/registry.ts, bundled on the fly with esbuild, or taken
// prebuilt from `REGISTRY_LIB` (CI's publish job: it never installs dependencies, see plugins.yaml).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [outFile = "registry.json", remote = "origin"] = process.argv.slice(2);

async function registryLib() {
  if (process.env.REGISTRY_LIB) return import(pathToFileURL(path.resolve(process.env.REGISTRY_LIB)).href);
  const { default: esbuild } = await import("esbuild");
  const bundle = await esbuild.build({
    entryPoints: [path.join(root, "shared/src/registry.ts")],
    bundle: true,
    write: false,
    format: "esm",
    platform: "neutral",
    logLevel: "error"
  });
  const code = Buffer.from(bundle.outputFiles[0].text).toString("base64");
  return import(`data:text/javascript;base64,${code}`);
}
const { registryFromTags } = await registryLib();

const refs = execFileSync("git", ["ls-remote", "--tags", remote], { cwd: root, encoding: "utf8" });
const tags = refs
  .split("\n")
  .map((line) => line.split("\t")[1] ?? "")
  .filter((ref) => ref.startsWith("refs/tags/") && !ref.endsWith("^{}"))
  .map((ref) => ref.slice("refs/tags/".length));

const registry = registryFromTags(tags);
fs.writeFileSync(outFile, `${JSON.stringify(registry, null, 2)}\n`);
const plugins = Object.values(registry.plugins);
console.log(`${outFile}: ${plugins.length} plugins`);
for (const p of plugins) console.log(`  ${p.id} ${p.latest} (${p.versions.length} versions)`);
