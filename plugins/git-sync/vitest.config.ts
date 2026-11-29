import { defineConfig } from "vitest/config";

// Real git processes: each flow spawns dozens of them.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
