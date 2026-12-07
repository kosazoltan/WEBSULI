/**
 * E2E harness signal handling (review #296, #858; S9 docs/specs/2026-12-07-forras-regex-tesztek.md): on Ctrl+C / SIGTERM the
 * `finally` of run-e2e-tests.ts does not run, so the handler stops the running child tree FIRST (and waits for it), then removes
 * the own disposable container, releases the E2E lock and exits with 130. One-shot per signal. Extracted so the behaviour is
 * testable with an injected process (a real SIGTERM does not run handlers on Windows).
 */
type Once = { once(event: string, listener: () => void): unknown };

export interface SignalCleanupOptions<C> {
  proc?: Once;
  signals?: readonly string[];
  getActive: () => C | undefined;
  stopTree: (child: C | undefined) => Promise<void>;
  cleanup: () => void;
  release: () => void;
  exit?: (code: number) => void;
  log?: (line: string) => void;
}

export const HARNESS_SIGNALS = ["SIGINT", "SIGTERM"] as const;

export function installSignalCleanup<C>({
  proc = process, signals = HARNESS_SIGNALS, getActive, stopTree, cleanup, release,
  exit = (code) => process.exit(code), log = (line) => console.error(line),
}: SignalCleanupOptions<C>): void {
  for (const signal of signals) {
    proc.once(signal, () => {
      log(`[E2E-HARNESS] ${signal} — a futó gyerek-folyamatfa és a saját konténer leállítása…`);
      // #858: stop the running child tree and wait for its exit BEFORE the lock is released; a failing stop must not skip cleanup.
      void Promise.resolve()
        .then(() => stopTree(getActive()))
        .catch(() => undefined)
        .finally(() => {
          cleanup();
          release();
          exit(130);
        });
    });
  }
}
