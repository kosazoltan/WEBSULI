import { defineConfig, devices } from "@playwright/test";
// TGM S6c-2a (docs/specs/2026-11-29-tgm-s6c2a-sav-abrak.md): a négy leíratlan ábrafajta sávszínű megjelenítője — vite, mérőlecke.
export default defineConfig({
  testDir: "./tests", testMatch: "variety-visuals.spec.ts", timeout: 90_000, workers: 1,
  use: { ...devices["Desktop Chrome"], serviceWorkers: "block", baseURL: "http://127.0.0.1:5199" },
  webServer: { command: "npx cross-env VITE_ENABLE_RUNTIME_PROBE=1 vite --host 127.0.0.1 --port 5199 --strictPort", url: "http://127.0.0.1:5199", reuseExistingServer: false, timeout: 120_000 },
});
