import { defineConfig, devices } from "@playwright/test";

// Fast local run of the admin design spec (docs/specs/2026-11-29-admin-dizajn.md): Vite dev server only, API mocked in the test.
// CI runs the same spec under playwright.config.ts (it is a *.spec.ts file).
export default defineConfig({
  testDir: "./tests", testMatch: "admin-dizajn.spec.ts", timeout: 300_000, workers: 2,
  use: { ...devices["Desktop Chrome"], serviceWorkers: "block", baseURL: "http://127.0.0.1:5191" },
  webServer: { command: "npx cross-env VITE_ENABLE_RUNTIME_PROBE=1 vite --host 127.0.0.1 --port 5191 --strictPort", url: "http://127.0.0.1:5191", reuseExistingServer: false, timeout: 120_000 },
});
