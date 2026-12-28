/**
 * LEARNING-DB-GYORSITAS (docs/specs/2026-12-09-learning-db-gyorsitas.md): the disposable-PostgreSQL integration files run
 * with bounded parallelism instead of one after the other. Measured root cause: ~half of the serial wall time was per-file
 * process start-up (tsx + server imports), and every file waited for all previous ones under one fixed 600 s budget.
 * Isolation: every slot owns its own PostgreSQL container, and every file starts on a fresh `websuli_test` database cloned
 * from the slot's migrated template (`CREATE DATABASE … TEMPLATE`), so no file sees another file's rows.
 */

/** The integration files of `npm run test:learning-db` (unchanged set; longest measured first for a short makespan). */
export const INTEGRATION_FILES: readonly string[] = [
  "tests/advent-routes-db.integration.ts",
  "tests/advent-db.integration.ts",
  "tests/tracks-db.integration.ts",
  "tests/lesson-result-email-partial-db.integration.ts",
  "tests/quiz-bank-scale-db.integration.ts",
  "tests/lesson-result-handoff-db.integration.ts",
  "tests/player-account-db.integration.ts",
  "tests/learning-db.integration.ts",
  "tests/lesson-result-combined-db.integration.ts",
  "tests/admin-authz-matrix-db.integration.ts",
  "tests/own-materials-visibility-db.integration.ts",
  "tests/billing-withdrawal-db.integration.ts",
  "tests/lesson-result-email-db.integration.ts",
  "tests/player-auth-db.integration.ts",
  "tests/newsletter-db.integration.ts",
  "tests/material-classroom-db.integration.ts",
  "tests/admin-allowlist-db.integration.ts",
  "tests/lesson-result-shutdown-db.integration.ts",
  "tests/family-accounts-db.integration.ts",
  "tests/family-result-email-db.integration.ts",
  "tests/db-backup-db.integration.ts",
  "tests/content-paywall-db.integration.ts",
  "tests/set-admin-script-db.integration.ts",
  "tests/lesson-draft-db.integration.ts",
  "tests/workflow-db.integration.ts",
  "tests/billing-documents-db.integration.ts",
  "tests/billing-purchase-db.integration.ts",
  "tests/own-materials-db.integration.ts",
  "tests/billing-db.integration.ts",
  "tests/billing-stripe-db.integration.ts",
  "tests/unsubscribe-db.integration.ts",
  "tests/lesson-text-fix-db.integration.ts",
  "tests/tap-lesson-db.integration.ts",
  "tests/hand-lesson-db.integration.ts",
  "tests/log-retention-db.integration.ts",
  "tests/lesson-clips-db.integration.ts",
  "tests/lesson-skill-db.integration.ts",
  "tests/design-assets-db.integration.ts",
  "tests/review-db.integration.ts",
  "tests/daily-reminder-db.integration.ts",
  "tests/improve-job-dup-db.integration.ts",
  "tests/tts-audio-db.integration.ts",
  "tests/blockcraft-score-version-db.integration.ts",
  "tests/lesson-result-pending-db.integration.ts",
  "tests/source-images-db.integration.ts",
  "tests/advent-announce-db.integration.ts",
];

/**
 * Parallel files = PostgreSQL containers. 4 (measured 2026-12-09, 390 tests): ~100 s wall instead of 328–447 s serial;
 * modelled LPT makespan 87 s, so the budget keeps > 3× headroom while most of the 24 cores stay free for the machine.
 */
export const INTEGRATION_CONCURRENCY = 4;

/** The database every integration file connects to (the files assert this exact name before touching anything). */
export const TEST_DATABASE = "websuli_test";
/** The migrated schema every file's database is cloned from. */
export const TEMPLATE_DATABASE = "websuli_template";

/**
 * Runs `worker` for every item with at most `limit` items in flight. Each in-flight item holds one slot id
 * (0 … limit-1) exclusively — a slot maps to one database container, so two files never share a database at once.
 * Results keep the input order. A rejected worker stops new starts and rejects after the running ones settle.
 */
export async function runBounded<T, R>(items: readonly T[], limit: number, worker: (item: T, slot: number) => Promise<R>): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`Invalid concurrency: ${limit}`);
  const results: R[] = new Array(items.length);
  let next = 0;
  let failure: { error: unknown } | undefined;
  const lane = async (slot: number) => {
    while (!failure && next < items.length) {
      const index = next++;
      try { results[index] = await worker(items[index], slot); }
      catch (error) { failure ??= { error }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, (_, slot) => lane(slot)));
  if (failure) throw failure.error;
  return results;
}

export type TestCounts = { tests: number; suites: number; pass: number; fail: number; cancelled: number; skipped: number; todo: number };
const COUNT_KEYS = ["tests", "suites", "pass", "fail", "cancelled", "skipped", "todo"] as const;

/** The `ℹ <key> <n>` summary of one `node --test` run (spec reporter); null if the run printed no complete summary. */
export function parseCounts(output: string): TestCounts | null {
  const text = output.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g"), ""); // ANSI colours, if any
  const counts: Partial<TestCounts> = {};
  for (const key of COUNT_KEYS) {
    const all = [...text.matchAll(new RegExp(`^ℹ ${key} (\\d+)\\s*$`, "gm"))];
    if (all.length === 0) return null;
    counts[key] = Number(all[all.length - 1][1]);
  }
  return counts as TestCounts;
}

export function sumCounts(list: readonly TestCounts[]): TestCounts {
  const total: TestCounts = { tests: 0, suites: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  for (const counts of list) for (const key of COUNT_KEYS) total[key] += counts[key];
  return total;
}

const quoteIdent = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
  return `"${name}"`;
};

/** Statements (each outside a transaction, on the `postgres` maintenance database) giving a file a fresh database. */
export function freshDatabaseStatements(target = TEST_DATABASE, template = TEMPLATE_DATABASE): string[] {
  return [
    `DROP DATABASE IF EXISTS ${quoteIdent(target)} WITH (FORCE)`,
    `CREATE DATABASE ${quoteIdent(target)} TEMPLATE ${quoteIdent(template)}`,
  ];
}

/**
 * Wall time of `durations` on `lanes` lanes when, like `runBounded`, the next item (in the given order) starts on the first
 * lane that frees up. With the longest items first this is the longest-processing-time-first schedule.
 */
export function makespan(durations: readonly number[], lanes: number): number {
  const loads = new Array(Math.max(1, lanes)).fill(0);
  for (const d of durations) { const i = loads.indexOf(Math.min(...loads)); loads[i] += d; }
  return Math.max(...loads);
}
