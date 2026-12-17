import { defineConfig, devices } from "@playwright/test";
// HALMAZ-ABRA-FELIRAT-ATFEDES (docs/specs/2026-12-07-halmaz-abra-felirat.md): the live figure-label audit. It renders exported
// published visuals (VISUAL_AUDIT_IN, a JSON array read outside the repo) through the probe page on a local vite server and writes
// per-figure label geometry to VISUAL_AUDIT_OUT. Not part of the e2e suite (no `.spec.ts`); run it only on demand, under nehez.sh.
const port = Number(process.env.VISUAL_AUDIT_PORT ?? 5193);
export default defineConfig({
  testDir: "./tests", testMatch: ["visual-label-audit.audit.ts"], timeout: 30 * 60_000,
  workers: 1, reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], serviceWorkers: "block", baseURL: `http://127.0.0.1:${port}` },
  webServer: { command: `npx cross-env VITE_ENABLE_RUNTIME_PROBE=1 vite --host 127.0.0.1 --port ${port} --strictPort`, url: `http://127.0.0.1:${port}`, reuseExistingServer: false, timeout: 180_000 },
});
