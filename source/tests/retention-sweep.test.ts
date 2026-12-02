import test from "node:test";
import assert from "node:assert/strict";
import {
  NEVER_PURGE_TABLES, RETENTION_POLICIES, retentionSweepMode, runRetentionSweep, startRetentionSweeper,
  type RetentionDb, type RetentionPolicy,
} from "../server/retention-sweep";

/* P-054 J10B (docs/specs/2026-12-02-megorzesi-javaslat.md): the nightly retention sweep ships DISABLED. Default mode is `off`,
   `dry-run` only counts (SELECT inside a READ ONLY transaction), and `apply` writes only policies the owner approved — none yet. */

type Call = { kind: "read" | "write"; text: string };
function fakeDb(rows: Record<string, unknown> = { rows: 3, bytes: 1024 }): { db: RetentionDb; calls: Call[] } {
  const calls: Call[] = [];
  const db: RetentionDb = {
    readOnly: async (fn) => fn(async (text) => { calls.push({ kind: "read", text }); return [rows]; }),
    write: async (text) => { calls.push({ kind: "write", text }); return 2; },
  };
  return { db, calls };
}

test("mode: unset / off / unknown value → off; only exact dry-run / apply switch it on", () => {
  assert.equal(retentionSweepMode({}), "off");
  assert.equal(retentionSweepMode({ RETENTION_SWEEP: "off" }), "off");
  assert.equal(retentionSweepMode({ RETENTION_SWEEP: "yes" }), "off");
  assert.equal(retentionSweepMode({ RETENTION_SWEEP: "dry-run" }), "dry-run");
  assert.equal(retentionSweepMode({ RETENTION_SWEEP: " Dry-Run " }), "dry-run");
  assert.equal(retentionSweepMode({ RETENTION_SWEEP: "apply" }), "apply");
});

test("off mode issues no query at all", async () => {
  const { db, calls } = fakeDb();
  const out = await runRetentionSweep({ mode: "off", db });
  assert.equal(calls.length, 0);
  assert.deepEqual(out.policies, []);
});

test("dry-run only counts: every statement is a read-only SELECT, nothing is written", async () => {
  const { db, calls } = fakeDb();
  const out = await runRetentionSweep({ mode: "dry-run", db });
  assert.equal(calls.length, RETENTION_POLICIES.length);
  for (const c of calls) {
    assert.equal(c.kind, "read");
    assert.match(c.text, /^SELECT /);
    assert.doesNotMatch(c.text, /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP)\b/i);
  }
  assert.equal(out.policies.length, RETENTION_POLICIES.length);
  for (const p of out.policies) { assert.equal(p.rows, 3); assert.equal(p.bytes, 1024); assert.equal(p.applied, 0); }
});

test("apply mode never writes an unapproved policy (today: all of them)", async () => {
  const { db, calls } = fakeDb();
  const out = await runRetentionSweep({ mode: "apply", db });
  assert.equal(calls.filter((c) => c.kind === "write").length, 0);
  assert.ok(out.policies.every((p) => p.applied === 0));
});

test("apply mode writes an approved policy in a bounded batch", async () => {
  const synthetic: RetentionPolicy = {
    id: "synthetic", table: "email_logs", kind: "delete", days: 365, approved: true,
    where: "created_at < now() - interval '365 days'", sizeExpr: "pg_column_size(email_logs.*)",
  };
  const { db, calls } = fakeDb();
  const out = await runRetentionSweep({ mode: "apply", db, policies: [synthetic], batch: 50 });
  const writes = calls.filter((c) => c.kind === "write");
  assert.equal(writes.length, 1);
  assert.match(writes[0].text, /^DELETE FROM email_logs WHERE id IN \(SELECT id FROM email_logs WHERE .* LIMIT 50\)$/);
  assert.equal(out.policies[0].applied, 2);
});

test("no policy is approved yet — approval is a separate PR after the owner form", () => {
  assert.ok(RETENTION_POLICIES.length > 0);
  assert.deepEqual(RETENTION_POLICIES.filter((p) => p.approved).map((p) => p.id), []);
});

test("learner results, audits and the arbiter cache are never targeted", () => {
  for (const t of ["lesson_attempts", "task_results", "concept_results", "lesson_result_emails", "review_events",
    "lesson_skill_audits", "arbiter_verdicts"]) assert.ok(NEVER_PURGE_TABLES.includes(t), t);
  for (const p of RETENTION_POLICIES) assert.ok(!NEVER_PURGE_TABLES.includes(p.table), p.id);
});

test("studio_jobs: only the finished jobs' conversation is cleared; the row and cost columns stay", () => {
  const p = RETENTION_POLICIES.filter((x) => x.table === "studio_jobs");
  assert.equal(p.length, 1);
  assert.equal(p[0].kind, "clear-field");
  assert.match(p[0].where, /output \? 'htmlFileId'/);
  assert.match(p[0].set ?? "", /^output = output #- '\{singleRun,conversation\}'$/);
});

test("every policy has an age cutoff matching its days", () => {
  for (const p of RETENTION_POLICIES) assert.match(p.where, new RegExp(`interval '${p.days} days'`), p.id);
});

test("sweeper does not start in off mode; starts and repeats daily otherwise", async () => {
  let scheduled = 0;
  const timers = { setInterval: () => { scheduled++; return { unref() {} }; } };
  const { db, calls } = fakeDb();
  assert.equal(startRetentionSweeper({ mode: "off", db, timers }), null);
  assert.equal(scheduled, 0);
  const run = startRetentionSweeper({ mode: "dry-run", db, timers });
  assert.ok(run);
  await run();
  assert.equal(scheduled, 1);
  assert.ok(calls.length > 0 && calls.every((c) => c.kind === "read"));
});
