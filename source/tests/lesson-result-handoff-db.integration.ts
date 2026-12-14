import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { sql } from "drizzle-orm";
import { knowledgeMaps, lessons } from "../shared/schema";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";

// EMAIL-FELBESZAKADT-DEPLOY (docs/specs/2026-12-02-eredmeny-email-atadas.md; owner decision A, 2026-12-02): on shutdown the waiting
// "abandoned quiz" mail is handed off to the database, another instance adopts it with the remaining delay, and a final submitted
// meanwhile on ANY instance suppresses it. Two instances = two separate module instances of server/lesson-result-email.ts sharing
// one disposable Postgres. The two timelines are the measured Render ones (6beb5fda, c7f6626f — 2026-12-01).
const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.pathname, "/websuli_test");
assert.match(process.env.WEBSULI_DISPOSABLE_DB ?? "", /^websuli-learning-test-[a-f0-9]{12}$/);
process.env.ADMIN_EMAILS = "admin-a@example.test, admin-b@example.test";
process.env.RESULT_PARTIAL_EMAIL = "on";
const { db, dbPool } = await import("../server/db");
type Instance = typeof import("../server/lesson-result-email");
const A: Instance = await import("../server/lesson-result-email");
// A query suffix gives a separate module instance (its own in-memory state) — the "new" Render instance.
const specB = "../server/lesson-result-email.ts?instance=b";
const specC = "../server/lesson-result-email.ts?instance=c";
const B = (await import(specB)) as Instance;
const C = (await import(specC)) as Instance;

const DELAY = 1500;
const sent: Array<{ subject: string; to: string; via: string }> = [];
const failing = new Set<string>();
const failedVia: string[] = []; // FLAKE-HANDOFF-T0: every send that hit the "provider down" fault
for (const [via, inst] of [["A", A], ["B", B], ["C", C]] as const) {
  inst.setResultSender(async (subject, _html, to) => { if (failing.has(via)) { failedVia.push(via); throw new Error("provider down"); } sent.push({ subject, to, via }); });
  inst.setPartialDelay(DELAY);
  inst.setRetryDelay(60_000);
}
const lesson = fusionFixture();
const q = lesson.experience!.quiz;
const bases = new Map<Instance, string>();
const closers: Array<() => void> = [];
before(async () => {
  await db.insert(knowledgeMaps).values({ id: "handoff-map", title: "Átadás", subject: "matematika", classroom: 7, sourceFiles: [], inputHash: "handoff-integration-only" });
  await db.insert(lessons).values({ id: "handoff-lesson", mapId: "handoff-map", json: lesson, version: 1, publishedAt: new Date() });
  for (const inst of [A, B]) {
    const app = express();
    app.use(express.json());
    app.use("/api/lessons", inst.lessonResultsRouter);
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    bases.set(inst, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    closers.push(() => server.close());
  }
});
after(async () => { for (const c of closers) c(); for (const inst of [A, B, C]) { inst.setResultSender(null); inst.resetResultShutdownForTests(); } await dbPool.end(); });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const waitFor = async (pred: () => boolean) => { for (let i = 0; i < 80 && !pred(); i++) await sleep(50); };
const picksOf = (n: number) => Object.fromEntries(q.slice(0, n).map(x => [x.id, x.correctIndex]));
const post = async (inst: Instance, fingerprint: string, roundId: string, body: Record<string, unknown>) => {
  const res = await fetch(`${bases.get(inst)}/api/lessons/handoff-lesson/results`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "quiz", roundId, fingerprint, ...body }) });
  return { status: res.status, json: await res.json() as Record<string, unknown> };
};
const partialMails = () => sent.filter(m => /félbehagyva/.test(m.subject));
// One mail = one message per admin recipient (ADMIN_EMAILS has two): "exactly one mail" is exactly one per recipient.
const ADMINS = ["admin-a@example.test", "admin-b@example.test"];
const recipientsOf = (mails: Array<{ to: string }>) => mails.map(m => m.to).sort();
const finalMails = () => sent.filter(m => !/félbehagyva/.test(m.subject));
// Each test starts without other tests' leftover handed-off rows (they would be adopted by the next adoption call).
const reset = async () => { sent.length = 0; failing.clear(); failedVia.length = 0; A.resetResultShutdownForTests(); await db.execute(sql`UPDATE lesson_result_partial_handoff SET status = 'dropped', payload = NULL WHERE status = 'pending'`); };
const handoffRows = async (roundId: string) => (await db.execute(sql`SELECT status, payload IS NULL AS scrubbed FROM lesson_result_partial_handoff
  WHERE lesson_id = 'handoff-lesson' AND round_id = ${roundId}`)).rows as Array<{ status: string; scrubbed: boolean }>;

test("6beb5fda: snapshot on the old instance, the learner's final on the NEW instance, then the old one shuts down -> no abandoned mail", async () => {
  await reset();
  const now = Date.now();
  // 17:31:05 the 36% snapshot reaches the old instance (A)
  assert.equal((await post(A, "fp-6beb", "h1-old", { picks: picksOf(9), partial: true, lastAnsweredAt: now, startedAt: now - 60_000 })).json.queued, true);
  // 17:37:57 the 80% final of a newer round arrives at the new instance (B)
  await post(B, "fp-6beb", "h1-new", { picks: picksOf(20), startedAt: now - 5_000 });
  await waitFor(() => finalMails().length === 2);
  assert.equal(finalMails().length, 2);
  // 17:39:07 SIGTERM on the old instance
  await A.flushLessonResults(5000);
  assert.equal(partialMails().length, 0, "the old instance must not send the abandoned mail on shutdown");
  await B.adoptHandedOffPartials();
  await sleep(DELAY + 700);
  assert.equal(partialMails().length, 0, "the adopted snapshot is suppressed by the learner's final on the new instance");
});

test("c7f6626f: the old instance shuts down before the learner finishes on the new instance -> handed off, then suppressed", async () => {
  await reset();
  const now = Date.now();
  await post(A, "fp-c7f6", "h2-old", { picks: picksOf(1), partial: true, lastAnsweredAt: now, startedAt: now - 30_000 });
  // 18:26:44 SIGTERM on the old instance (the new one is already live)
  await A.flushLessonResults(5000);
  assert.equal(partialMails().length, 0, "the old instance must not send the 0% abandoned mail on shutdown");
  assert.deepEqual((await handoffRows("h2-old")).map(r => r.status), ["pending"], "handed off to the database");
  assert.equal(await B.adoptHandedOffPartials(), 1);
  // 18:31:28 the 72% final of a newer round on the new instance, before the snapshot is due
  await post(B, "fp-c7f6", "h2-new", { picks: picksOf(18), startedAt: now });
  await sleep(DELAY + 700);
  assert.equal(partialMails().length, 0);
  assert.equal(finalMails().length, 2);
});

test("a real abandonment is not lost: handed off on shutdown, adopted, sent once with the REMAINING delay", async () => {
  await reset();
  const now = Date.now();
  await post(A, "fp-real", "h3-real", { picks: picksOf(4), partial: true, lastAnsweredAt: now, startedAt: now - 20_000 });
  await A.flushLessonResults(5000);
  assert.equal(partialMails().length, 0);
  assert.equal(await B.adoptHandedOffPartials(), 1);
  await sleep(200);
  assert.equal(partialMails().length, 0, "not before it is due");
  await waitFor(() => partialMails().length >= 2);
  await sleep(300);
  assert.deepEqual(recipientsOf(partialMails()), ADMINS, "one abandoned mail (one message per admin)");
  assert.ok(partialMails().every(m => m.via === "B"));
  assert.deepEqual(await handoffRows("h3-real"), [{ status: "sent", scrubbed: true }]);
});

test("two instances adopting the same handed-off snapshot send exactly one mail (atomic claim)", async () => {
  await reset();
  const now = Date.now();
  await post(A, "fp-dup", "h4-dup", { picks: picksOf(3), partial: true, lastAnsweredAt: now, startedAt: now - 20_000 });
  await A.flushLessonResults(5000);
  assert.equal(await B.adoptHandedOffPartials(), 1);
  assert.equal(await C.adoptHandedOffPartials(), 1);
  await sleep(DELAY + 900);
  assert.deepEqual(recipientsOf(partialMails()), ADMINS, "exactly one abandoned mail — one message per admin, no duplicate from the second adopter");
});

test("a snapshot arriving DURING shutdown is handed off too (no immediate mail)", async () => {
  await reset();
  await A.flushLessonResults(1000);
  const now = Date.now();
  await post(A, "fp-late", "h5-late", { picks: picksOf(2), partial: true, lastAnsweredAt: now, startedAt: now - 10_000 });
  await sleep(300);
  assert.equal(partialMails().length, 0);
  for (let i = 0; i < 40 && !(await handoffRows("h5-late")).length; i++) await sleep(50);
  assert.deepEqual((await handoffRows("h5-late")).map(r => r.status), ["pending"]);
});

test("a failed handoff write falls back to the immediate send (the real abandonment is not lost)", async () => {
  await reset();
  const now = Date.now();
  await post(A, "fp-fault", "h6-fault", { picks: picksOf(2), partial: true, lastAnsweredAt: now, startedAt: now - 10_000 });
  A.setHandoffFault(() => { throw new Error("db down"); });
  try { await A.flushLessonResults(5000); } finally { A.setHandoffFault(null); }
  assert.equal(partialMails().length, 2);
  assert.deepEqual(await handoffRows("h6-fault"), []);
});

test("review #811 T0: a failed first send's retry still honours a final of the learner on ANOTHER instance", async () => {
  await reset();
  A.setPartialDelay(50);
  try {
    failing.add("A");
    const now = Date.now();
    await post(A, "fp-retry", "h7-retry", { picks: picksOf(3), partial: true, lastAnsweredAt: now, startedAt: now - 20_000 });
    // FLAKE-HANDOFF-T0 (12-14 04:47, 1 of 272 runs, 3 parallel chains): a fixed 400 ms sleep let the fault be lifted before
    // A's first (50 ms delayed) send ran under load -> it succeeded and 2 partial mails went out. Wait for the failed send.
    await waitFor(() => failedVia.includes("A"));
    failing.delete("A");
    // the learner finishes a newer round on the new instance before the 60 s retry
    await post(B, "fp-retry", "h7-newer", { picks: picksOf(20), startedAt: now });
    await waitFor(() => finalMails().length === 2);
    await sleep(200);
    await A.flushLessonResults(5000); // runs the deferred retry at once
    assert.equal(partialMails().length, 0);
  } finally { A.setPartialDelay(DELAY); }
});

test("review #811 T1: an adopted snapshot with MORE answers replaces the instance's local one for the same round (R7)", async () => {
  await reset();
  const now = Date.now();
  // the new instance (B) holds 4 answers of the round, the old one (A) 9 — then A shuts down
  await post(B, "fp-merge", "h8-merge", { picks: picksOf(4), partial: true, lastAnsweredAt: now, startedAt: now - 30_000 });
  await post(A, "fp-merge", "h8-merge", { picks: picksOf(9), partial: true, lastAnsweredAt: now, startedAt: now - 30_000 });
  await A.flushLessonResults(5000);
  await B.adoptHandedOffPartials();
  await sleep(DELAY + 900);
  assert.deepEqual(recipientsOf(partialMails()), ADMINS);
  assert.ok(partialMails().every(m => /félbehagyva: 9 \//.test(m.subject)), partialMails().map(m => m.subject).join(" | "));
});

test("review #811 V1: a handed-off snapshot of a round finalized elsewhere is dropped in the DB (not re-adopted, never sent later)", async () => {
  await reset();
  const now = Date.now();
  await post(A, "fp-fin", "h9-final", { picks: picksOf(3), partial: true, lastAnsweredAt: now, startedAt: now - 20_000 });
  // the SAME round is finalized on the new instance
  await post(B, "fp-fin", "h9-final", { picks: picksOf(20), startedAt: now - 20_000 });
  await waitFor(() => finalMails().length === 2);
  await A.flushLessonResults(5000);
  await B.adoptHandedOffPartials();
  await sleep(DELAY + 700);
  assert.equal(partialMails().length, 0);
  assert.deepEqual((await handoffRows("h9-final")).map(r => r.status), ["dropped"]);
});

test("review #811 V2: an adopted snapshot is refreshed when a later handoff upserts MORE answers into the same row", async () => {
  await reset();
  const now = Date.now();
  await post(A, "fp-refresh", "h10-refresh", { picks: picksOf(4), partial: true, lastAnsweredAt: now, startedAt: now - 30_000 });
  await A.flushLessonResults(5000);
  assert.equal(await B.adoptHandedOffPartials(), 1);
  // another stopping instance hands off the same round with 9 answers (same pending row, upserted)
  A.resetResultShutdownForTests();
  await post(A, "fp-refresh", "h10-refresh", { picks: picksOf(9), partial: true, lastAnsweredAt: Date.now(), startedAt: now - 30_000 });
  await A.flushLessonResults(5000);
  assert.equal(await B.adoptHandedOffPartials(), 1, "re-adopted with the richer payload");
  await waitFor(() => partialMails().length >= 2);
  await sleep(300);
  assert.deepEqual(recipientsOf(partialMails()), ADMINS);
  assert.ok(partialMails().every(m => /félbehagyva: 9 \//.test(m.subject)), partialMails().map(m => m.subject).join(" | "));
});
