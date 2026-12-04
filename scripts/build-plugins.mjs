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

// Lazy libraries (opt-in per plugin: "oddsidian": { "lazyLibs": { "<name>": "<entry>" } } in its
// package.json; the entry is a package name or a file like "./src/model/three-lib.ts").
// `import load from "lazy:<name>"` gets the entry bundled separately and stored as text inside
// main.js; `load()` runs it the first time and returns its exports. Obsidian then skips reading
// that code at startup. Only meant for odd-files' heavy, less common viewers.
function lazyLibsPlugin(dir, id) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const entries = new Map(Object.entries(pkg.oddsidian?.lazyLibs ?? {}));
  const packed = new Map();
  return {
    name: "lazy-libs",
    setup(build) {
      build.onResolve({ filter: /^lazy:/ }, (args) => {
        const name = args.path.slice("lazy:".length);
        if (!entries.has(name)) {
          return { errors: [{ text: `"${name}" isn't in "oddsidian.lazyLibs" of ${id}'s package.json` }] };
        }
        return { path: name, namespace: "lazy-lib" };
      });
      build.onLoad({ filter: /.*/, namespace: "lazy-lib" }, async (args) => {
        const name = args.path;
        const entry = entries.get(name);
        // Packages are packed once per run; local entry files again on every (watch) rebuild.
        if (!packed.has(name) || entry.startsWith(".")) {
          const result = await esbuild.build({
            // ESM entry (`export *`): picks the package's browser/ESM build, like a normal import would.
            stdin: { contents: `export * from ${JSON.stringify(entry)};`, resolveDir: dir },
            bundle: true,
            format: "cjs",
            platform: "browser",
            target: "es2022",
            external,
            minify: true,
            write: false,
            logLevel: "silent"
          });
          packed.set(name, `${result.outputFiles[0].text}\n//# sourceURL=${id}/lazy/${name}.js`);
        }
        return {
          contents: [
            `const source = ${JSON.stringify(packed.get(name))};`,
            "let lib;",
            "export default function load() {",
            "  if (!lib) {",
            "    const module = { exports: {} };",
            '    new Function("module", "exports", "require", source)(module, module.exports, require);',
            "    lib = module.exports;",
            "  }",
            "  return lib;",
            "}"
          ].join("\n"),
          loader: "js",
          resolveDir: dir
        };
      });
    }
  };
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
    // ESM packages bundled into CJS lose `import.meta` (esbuild makes it `{}`), and some call
    // `createRequire(import.meta.url)` when they load (the Claude Agent SDK in odd-agent): give them
    // a placeholder file URL so they load. Only builtins are required through it.
    // NOTE: only odd-agent (retired) needs this. Remove it when plugins/agent/ is deleted, after
    // checking that no other plugin's bundle uses `import.meta.url`.
    define: { "import.meta.url": JSON.stringify(`file:///obsidian-plugins/${id}/main.js`) },
    plugins: [
      lazyLibsPlugin(dir, id),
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
