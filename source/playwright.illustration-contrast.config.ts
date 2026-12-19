import { defineConfig, devices } from "@playwright/test";
// ILLUSZTRACIO-KONTRASZT-REJTES (docs/specs/2026-12-07-illusztracio-kontraszt.md): the targeted local run of
// tests/illustration-contrast.spec.ts on the probe page (local vite server, no database). The main config runs the same spec too.
const port = Number(process.env.ILLUSTRATION_PROBE_PORT ?? 5195);
export default defineConfig({
  testDir: "./tests", testMatch: ["illustration-contrast.spec.ts"], timeout: 45000,
  workers: 1, use: { ...devices["Desktop Chrome"], serviceWorkers: "block", baseURL: `http://127.0.0.1:${port}` },
  webServer: { command: `npx cross-env VITE_ENABLE_RUNTIME_PROBE=1 vite --host 127.0.0.1 --port ${port} --strictPort`, url: `http://127.0.0.1:${port}`, reuseExistingServer: false, timeout: 180_000 },
});
