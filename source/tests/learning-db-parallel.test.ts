// LEARNING-DB-GYORSITAS (docs/specs/2026-12-09-learning-db-gyorsitas.md): bounded-parallel, per-file isolated scheduling of
// the disposable-PostgreSQL integration files (source/scripts/run-learning-db-tests.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  INTEGRATION_CONCURRENCY, INTEGRATION_FILES, TEMPLATE_DATABASE, TEST_DATABASE, freshDatabaseStatements, makespan, parseCounts,
  runBounded, sumCounts,
} from "../scripts/learning-db-parallel";

const sourceDir = fileURLToPath(new URL("../", import.meta.url));
const harness = readFileSync(new URL("../scripts/run-learning-db-tests.ts", import.meta.url), "utf8");
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test("runBounded: never more than `limit` in flight, a slot is never shared at once, every item once, input order kept", async () => {
  const items = Array.from({ length: 23 }, (_, i) => i);
  let inFlight = 0; let peak = 0;
  const busy = new Set<number>();
  const seen: number[] = [];
  const results = await runBounded(items, 4, async (item, slot) => {
    assert.ok(slot >= 0 && slot < 4, `slot ${slot}`);
    assert.ok(!busy.has(slot), `slot ${slot} used by two files at once`);
    busy.add(slot); inFlight++; peak = Math.max(peak, inFlight); seen.push(item);
    for (let i = 0; i < (item % 5) + 1; i++) await tick();
    busy.delete(slot); inFlight--;
    return item * 10;
  });
  assert.equal(peak, 4);
  assert.deepEqual([...seen].sort((a, b) => a - b), items);
  assert.deepEqual(results, items.map(i => i * 10));
});

test("runBounded: fewer items than slots, limit 1 is serial, invalid limit rejected", async () => {
  assert.deepEqual(await runBounded(["a"], 4, async (x, slot) => `${x}${slot}`), ["a0"]);
  const order: number[] = [];
  await runBounded([1, 2, 3], 1, async (x, slot) => { assert.equal(slot, 0); order.push(x); await tick(); });
  assert.deepEqual(order, [1, 2, 3]);
  await assert.rejects(runBounded([1], 0, async x => x), /Invalid concurrency/);
});

test("runBounded: a failing worker stops new starts and rejects once the running ones settled", async () => {
  const started: number[] = []; let settled = 0;
  await assert.rejects(runBounded([1, 2, 3, 4, 5, 6], 2, async x => {
    started.push(x); await tick();
    if (x === 2) throw new Error("boom");
    await tick(); settled++;
  }), /boom/);
  assert.ok(!started.includes(6), `started after the failure: ${started}`);
  assert.equal(settled, started.length - 1);
});

test("parseCounts / sumCounts: the spec reporter summary of every file adds up; a missing summary is null", () => {
  const out = (n: number, fail: number) =>
    `✔ x (1ms)\n\u001b[34mℹ tests ${n}\u001b[39m\nℹ suites 1\nℹ pass ${n - fail}\nℹ fail ${fail}\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 12.5\n`;
  const a = parseCounts(out(10, 0)); const b = parseCounts(out(7, 2));
  assert.deepEqual(a, { tests: 10, suites: 1, pass: 10, fail: 0, cancelled: 0, skipped: 0, todo: 0 });
  assert.deepEqual(sumCounts([a!, b!]), { tests: 17, suites: 2, pass: 15, fail: 2, cancelled: 0, skipped: 0, todo: 0 });
  assert.equal(parseCounts("✔ x (1ms)\nℹ tests 3\n"), null);
});

test("freshDatabaseStatements: every file gets its own database cloned from the migrated template", () => {
  assert.deepEqual(freshDatabaseStatements(), [
    `DROP DATABASE IF EXISTS "${TEST_DATABASE}" WITH (FORCE)`,
    `CREATE DATABASE "${TEST_DATABASE}" TEMPLATE "${TEMPLATE_DATABASE}"`,
  ]);
  assert.equal(TEST_DATABASE, "websuli_test"); // the integration files assert this exact name before touching data
  assert.throws(() => freshDatabaseStatements('x"; DROP', TEMPLATE_DATABASE), /Unexpected database name/);
});

test("coverage unchanged: the same 44 integration files run, each exactly once", () => {
  assert.equal(new Set(INTEGRATION_FILES).size, INTEGRATION_FILES.length);
  assert.equal(INTEGRATION_FILES.length, 46);
  const onDisk = new Set(readdirSync(`${sourceDir}tests`).filter(f => f.endsWith(".integration.ts")).map(f => `tests/${f}`));
  for (const file of INTEGRATION_FILES) assert.ok(onDisk.has(file), file);
  // Not part of this suite before the change either (they have their own harnesses / no disposable-DB guard).
  assert.deepEqual([...onDisk].filter(f => !INTEGRATION_FILES.includes(f)).sort(),
    ["tests/scheduled-publishing-db.integration.ts", "tests/web-research-database.integration.ts"]);
});

test("harness: the files run through runBounded on isolated slots, budget stays 600 s, no retry", () => {
  assert.match(harness, /runBounded\(INTEGRATION_FILES, slots\.length,/);
  assert.match(harness, /for \(let i = 0; i < INTEGRATION_CONCURRENCY; i\+\+\)/);
  assert.match(harness, /freshDatabaseStatements\(\)/);
  assert.match(harness, /\}, 600_000\);/);
  assert.doesNotMatch(harness, /--test-concurrency=1|retry|--test-skip/i);
});

// Measured 2026-12-09 (first full run of the parallel harness, 4 slots, nehez.sh slot + repo lock; D:/tmp/learningdb-utana1.log):
// wall seconds per file incl. process start-up and the 3 other files running next to it — so the serial sum is pessimistic,
// the parallel schedule realistic. Serial (the old harness) vs. bounded parallel against the 600 s budget.
const MEASURED_FILE_SECONDS: Record<string, number> = {
  "tests/advent-routes-db.integration.ts": 63.8,
  "tests/advent-db.integration.ts": 37.1,
  "tests/tracks-db.integration.ts": 37.0,
  "tests/lesson-result-email-partial-db.integration.ts": 23.7,
  "tests/quiz-bank-scale-db.integration.ts": 19.7,
  "tests/lesson-result-handoff-db.integration.ts": 18.6,
  "tests/player-account-db.integration.ts": 16.6,
  "tests/learning-db.integration.ts": 14.5,
  "tests/lesson-result-combined-db.integration.ts": 12.8,
  "tests/admin-authz-matrix-db.integration.ts": 12.1,
  "tests/own-materials-visibility-db.integration.ts": 9.0, // added 2026-12-27: same box
  "tests/billing-withdrawal-db.integration.ts": 9.0, // added 2026-12-27: same box
  "tests/lesson-result-email-db.integration.ts": 8.9,
  "tests/player-auth-db.integration.ts": 8.1,
  "tests/newsletter-db.integration.ts": 8.0,
  "tests/material-classroom-db.integration.ts": 8.0,
  "tests/admin-allowlist-db.integration.ts": 7.6,
  "tests/lesson-result-shutdown-db.integration.ts": 7.4,
  "tests/family-accounts-db.integration.ts": 7.3, // added 2026-12-26: same harness, 4 slots, local PostgreSQL 16 on a 2-core Linux box
  "tests/family-result-email-db.integration.ts": 7.2, // added 2026-12-26: same harness, local PostgreSQL 17 on a 2-core Linux box
  "tests/db-backup-db.integration.ts": 7.0, // added 2026-12-26: same harness, 4 slots, local PostgreSQL 16 on a 2-core Linux box
  "tests/content-paywall-db.integration.ts": 6.9, // added 2026-12-26: same box
  "tests/set-admin-script-db.integration.ts": 5.8,
  "tests/lesson-draft-db.integration.ts": 5.7,
  "tests/workflow-db.integration.ts": 5.5,
  "tests/billing-documents-db.integration.ts": 5.3, // added 2026-12-27: same box
  "tests/billing-purchase-db.integration.ts": 4.8, // added 2026-12-27: same box
  "tests/own-materials-db.integration.ts": 4.7, // added 2026-12-27: same box
  "tests/billing-db.integration.ts": 4.4, // added 2026-12-26: same box
  "tests/billing-stripe-db.integration.ts": 4.3, // added 2026-12-26: same box
  "tests/unsubscribe-db.integration.ts": 3.8, // added 2026-12-27: same box
  "tests/lesson-text-fix-db.integration.ts": 3.8, // added 2026-12-27: same box
  "tests/tap-lesson-db.integration.ts": 3.5, // added 2026-12-28: same box
  "tests/hand-lesson-db.integration.ts": 3.5, // added 2026-12-28: same box
  "tests/log-retention-db.integration.ts": 3.5, // added 2026-12-27: same box
  "tests/lesson-clips-db.integration.ts": 3.5,
  "tests/lesson-skill-db.integration.ts": 3.1,
  "tests/design-assets-db.integration.ts": 3.0,
  "tests/review-db.integration.ts": 2.6,
  "tests/daily-reminder-db.integration.ts": 2.5,
  "tests/improve-job-dup-db.integration.ts": 2.2,
  "tests/tts-audio-db.integration.ts": 2.0,
  "tests/blockcraft-score-version-db.integration.ts": 1.8,
  "tests/lesson-result-pending-db.integration.ts": 1.8,
  "tests/source-images-db.integration.ts": 1.8,
  "tests/advent-announce-db.integration.ts": 1.7,
};

test("budget: the measured files fit in ≤ 50% of the 600 s budget at the chosen concurrency (serial does not)", () => {
  const durations = INTEGRATION_FILES.map(file => MEASURED_FILE_SECONDS[file]);
  assert.ok(durations.every(d => typeof d === "number" && d > 0), "every file has a measured duration");
  const serial = makespan(durations, 1);
  assert.ok(serial > 300, `serial ${serial} s`);
  assert.ok(INTEGRATION_CONCURRENCY >= 2 && INTEGRATION_CONCURRENCY <= 4, `concurrency ${INTEGRATION_CONCURRENCY}`);
  const parallel = makespan(durations, INTEGRATION_CONCURRENCY);
  assert.ok(parallel <= 300, `parallel ${parallel} s`);
  // longest first: the order of the list is the LPT order of the measurement
  assert.deepEqual(durations, [...durations].sort((a, b) => b - a));
});
