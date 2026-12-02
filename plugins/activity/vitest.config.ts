import { defineConfig } from "vitest/config";

// The history test runs real git processes.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
