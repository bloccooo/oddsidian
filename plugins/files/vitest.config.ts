import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests load lazy libraries directly (the build packs them; see src/lazy-libs.d.ts).
export default defineConfig({
  resolve: {
    alias: [{ find: /^lazy:(.*)$/, replacement: fileURLToPath(new URL("./test/lazy/$1.ts", import.meta.url)) }]
  }
});
