import FingerprintJS from "@fingerprintjs/fingerprintjs";
import { logger } from "./logger";

/**
 * A FingerprintJS betöltési opciói (docs/specs/2026-11-29-fp-telemetria-ki.md): a `monitoring: false` kikapcsolja a könyvtár
 * telepítési statisztika-kérését (m1.openfpcdn.io/…/npm-monitoring) — harmadik félhez menő kérés, hibás végpontnál
 * konzolhibát ír. A v5 típusai a mezőt nem hirdetik, a könyvtár kódja olvassa (`options.monitoring ?? true`).
 */
export const FP_LOAD_OPTIONS: Readonly<NonNullable<Parameters<typeof FingerprintJS.load>[0]> & { monitoring: false }> = Object.freeze({ monitoring: false as const });

// Singleton fingerprint cache to avoid multiple FingerprintJS loads
let fingerprintCache: string | null = null;
let fingerprintPromise: Promise<string> | null = null;

export async function getFingerprint(): Promise<string> {
  // Return cached fingerprint if available
  if (fingerprintCache) {
    return fingerprintCache;
  }

  // If already loading, wait for that promise
  if (fingerprintPromise) {
    return fingerprintPromise;
  }

  // Load fingerprint
  fingerprintPromise = (async () => {
    try {
      const fp = await FingerprintJS.load(FP_LOAD_OPTIONS);
      const result = await fp.get();
      fingerprintCache = result.visitorId;
      return fingerprintCache;
    } catch (error) {
      logger.error("Failed to get fingerprint:", error);
      fingerprintCache = "anonymous";
      return fingerprintCache;
    } finally {
      fingerprintPromise = null;
    }
  })();

  return fingerprintPromise;
}

