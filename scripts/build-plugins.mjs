#!/usr/bin/env node
// Builds every plugin in plugins/* into dist/plugins/<id>/ (manifest.json, main.js, styles.css).
//
//   node scripts/build-plugins.mjs                      # production build of all plugins
//   node scripts/build-plugins.mjs --only git-sync      # just one plugin folder
//   node scripts/build-plugins.mjs --watch --vault ~/vaults/test
//       # watch mode; also copies the output into <vault>/.obsidian/plugins/<id>/
//       # and drops a `.hotreload` marker for the community "Hot Reload" plugin.
//
// The vault can also come from the OBSIDIAN_VAULT env var.
import builtins from "builtin-modules";
import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const watch = args.includes("--watch");
const argValue = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = args[i + 1];
  return v && !v.startsWith("--") ? v : undefined;
};
const only = argValue("--only");
const vaultArg = argValue("--vault") ?? process.env.OBSIDIAN_VAULT;
const vault = vaultArg ? path.resolve(vaultArg.replace(/^~/, process.env.HOME ?? "~")) : undefined;

if (args.includes("--vault") && !vault) {
  console.error("--vault needs a path (or set OBSIDIAN_VAULT)");
  process.exit(1);
}
if (vault && !fs.existsSync(path.join(vault, ".obsidian"))) {
  console.error(`Not an Obsidian vault (no .obsidian folder): ${vault}`);
  process.exit(1);
}

const pluginsDir = path.join(root, "plugins");
const plugins = fs
  .readdirSync(pluginsDir)
  .filter((name) => !only || name === only)
  .map((name) => path.join(pluginsDir, name))
  .filter((dir) => fs.existsSync(path.join(dir, "manifest.json")));

if (plugins.length === 0) {
  console.error(only ? `No plugin folder named "${only}"` : "No plugins found");
  process.exit(1);
}

// Only what Obsidian itself provides at runtime. Other CodeMirror/Lezer packages
// (e.g. @codemirror/legacy-modes) get bundled into the plugin.
const external = [
  "obsidian",
  "electron",
  "@codemirror/autocomplete",
  "@codemirror/collab",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/lint",
  "@codemirror/search",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
  "@lezer/lr",
  ...builtins,
  ...builtins.map((m) => `node:${m}`)
];

function copyAssets(srcDir, id) {
  const outDirs = [path.join(root, "dist", "plugins", id)];
  if (vault) outDirs.push(path.join(vault, ".obsidian", "plugins", id));
  const built = path.join(outDirs[0], "main.js");
  for (const out of outDirs) {
    fs.mkdirSync(out, { recursive: true });
    fs.copyFileSync(path.join(srcDir, "manifest.json"), path.join(out, "manifest.json"));
    const styles = path.join(srcDir, "styles.css");
    if (fs.existsSync(styles)) fs.copyFileSync(styles, path.join(out, "styles.css"));
    if (out !== outDirs[0]) {
      fs.copyFileSync(built, path.join(out, "main.js"));
      fs.writeFileSync(path.join(out, ".hotreload"), "");
    }
  }
}

const contexts = [];
for (const dir of plugins) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const id = manifest.id;
  const ctx = await esbuild.context({
    entryPoints: [path.join(dir, "src", "main.ts")],
    outfile: path.join(root, "dist", "plugins", id, "main.js"),
    bundle: true,
    format: "cjs",
    platform: "browser",
    target: "es2022",
    external,
    logLevel: "info",
    sourcemap: watch ? "inline" : false,
    treeShaking: true,
    minify: false,
    banner: { js: `/* ${id} ${manifest.version} — built from the oddsidian monorepo. */` },
    plugins: [
      {
        name: "copy-assets",
        setup(build) {
          build.onEnd((result) => {
            if (result.errors.length > 0) return;
            copyAssets(dir, id);
            console.log(`✓ ${id} ${manifest.version}${vault ? ` → ${vault}` : ""}`);
          });
        }
      }
    ]
  });
  contexts.push(ctx);
}

if (watch) {
  // Also re-copy manifest/styles when they change (esbuild only watches the JS graph).
  for (const dir of plugins) {
    for (const file of ["manifest.json", "styles.css"]) {
      const p = path.join(dir, file);
      if (!fs.existsSync(p)) continue;
      fs.watchFile(p, { interval: 500 }, () => {
        const id = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")).id;
        copyAssets(dir, id);
      });
    }
  }
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  let failed = false;
  for (const ctx of contexts) {
    try {
      await ctx.rebuild();
    } catch {
      failed = true;
    }
    await ctx.dispose();
  }
  if (failed) process.exit(1);
}
