/**
 * Előfizetés S2d (docs/specs/2026-12-26-elofizetes-s2d-szuloi-level.md): a családi gyerek eredménylevele csak a szülőhöz megy. Eldobható
 * PostgreSQL, a szerverrel azonos útvonalak, valódi HTTP; a levélküldő teszt-küldő, illetve a Resend HTTP-hívásának helyettese.
 */
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { Client, dbPool, startApp } from "./support/authz-db-harness";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { gradeQuiz } from "../shared/lesson-result-email";

const { codeHash, emailHash, generateLinkToken, limitHash, linkHash, playerAuthKey } = await import("../server/player/codes");
const { createPlayerStore } = await import("../server/player/store");
const { learnerTokenFor } = await import("../server/learners");
const { resultRecipientsFor } = await import("../server/result-recipients");
const { roundKeyOf, sendLessonResult, setResultSender, setRetryDelay, setPartialDelay } = await import("../server/lesson-result-email");
const { sweepPendingResults } = await import("../server/lesson-result-sweeper");
const { createAdventStore } = await import("../server/advent/store");
const { adventMailReport, deliverAdventMail, setAdventSender } = await import("../server/advent/result-email");
const { dbResendWebhookStore } = await import("../server/email/resend-webhook");

const ADMIN = "admin@example.test", LESSON = "s2d-lesson";
const lesson = fusionFixture();
const quiz = lesson.experience!.quiz, task = lesson.experience!.tasks[0]!;
type Mail = { to: string; subject: string; html: string };
const sent: Mail[] = [];
const q = async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => (await dbPool.query(text, params)).rows as T[];
let app: Awaited<ReturnType<typeof startApp>>;
let guest: Client;

async function family(email: string, name = "Villám Róka") {
  const key = playerAuthKey(), hash = emailHash(key, email);
  await createPlayerStore(dbPool).insertCode({ emailNormalized: email, emailHash: hash, limitHash: limitHash(key, email), codeHash: codeHash(key, hash, "24682468"), linkHash: linkHash(key, generateLinkToken()) });
  const client = new Client(app.base);
  assert.equal((await client.request("POST", "/api/player/auth/verify", { kind: "code", email, code: "24682468" })).status, 200);
  await client.fetchCsrf();
  assert.equal((await client.request("POST", "/api/player/family", { terms: true, privacy: true, guardian: true })).status, 200);
  const made = await client.request("POST", "/api/player/family/children", { name, grade: 3 });
  assert.equal(made.status, 201, made.text);
  const id = (made.json as { child: { id: string } }).child.id;
  return { client, email, id, token: learnerTokenFor(id, 1)! };
}
const waitFor = async (what: string, done: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 100; i++) { if (await done()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail(`nem teljesült: ${what}`);
};
const settle = () => new Promise((r) => setTimeout(r, 400));
const submit = (learner: string | undefined, body: Record<string, unknown>) => guest.request("POST", `/api/lessons/${LESSON}/results`, { ...body, fingerprint: "fp-s2d", ...(learner ? { learner } : {}) });
const quizRound = (roundId: string, extra: Record<string, unknown> = {}) => ({ kind: "quiz", roundId, picks: { [quiz[0]!.id]: quiz[0]!.correctIndex }, ...extra });
const tasksRound = (roundId: string) => ({ kind: "tasks", roundId, answers: { [task.id]: task.sample } });

before(async () => {
  Object.assign(process.env, { PLAYER_ACCOUNTS: "on", FAMILY_ACCOUNTS: "on", ADMIN_EMAILS: ADMIN });
  setResultSender(async (subject, html, to) => { sent.push({ subject, html, to }); });
  setAdventSender(async (subject, html, to) => { sent.push({ subject, html, to }); });
  app = await startApp();
  guest = new Client(app.base);
  await guest.fetchCsrf();
  await q(`INSERT INTO knowledge_maps (id, title, subject, classroom, source_files, input_hash) VALUES ('s2d-map', 'S2d', 'matematika', 7, '[]', 's2d-only')`);
  await q(`INSERT INTO html_files (id, title, content, classroom) VALUES ('s2d-file', 'Törtek', '<p>x</p>', 3)`);
  await q(`INSERT INTO lessons (id, map_id, json, version, published_at) VALUES ($1, 's2d-map', $2, 1, now())`, [LESSON, JSON.stringify(lesson)]);
});
beforeEach(() => { sent.length = 0; delete process.env.RESULT_COMBINED_EMAIL; delete process.env.RESULT_PARTIAL_EMAIL; });
after(async () => { setResultSender(null); setAdventSender(null); await app.close(); await dbPool.end(); });

describe("eredménylevél a szülőnek", () => {
  it("D1 + D4: a végleges eredmény csak a szülőnek megy, teljes becenévvel; a tárolt nyomban nincs cím", async () => {
    const f = await family("d1@example.com");
    assert.equal((await submit(f.token, quizRound("d1-quiz"))).status, 202);
    await waitFor("szülői levél", () => sent.length === 1);
    await settle();
    assert.deepEqual(sent.map((m) => m.to), [f.email]);
    assert.match(sent[0]!.subject, /Villám Róka/);
    assert.match(sent[0]!.html, /https:\/\/websuli\.vip\/csalad/, "kikapcsolási link");
    const stored = JSON.stringify(await q(`SELECT delivered FROM lesson_result_emails WHERE lesson_id = $1`, [LESSON]));
    assert.match(stored, /family:/);
    assert.ok(!stored.includes(f.email) && !stored.includes(ADMIN));
    assert.equal((await q(`SELECT 1 FROM learner_activity WHERE learner_id = $1 AND kind = 'result'`, [f.id])).length, 1, "a gyerek naplójába egyszer");
    // Ugyanaz a kör újra: nincs második levél.
    await submit(f.token, quizRound("d1-quiz"));
    await settle();
    assert.equal(sent.length, 1);
  });

  it("D1: az összevont levél és a söprő pótlása is csak a szülőnek megy", async () => {
    process.env.RESULT_COMBINED_EMAIL = "on";
    const f = await family("d1b@example.com");
    assert.equal((await submit(f.token, tasksRound("d1b-tasks"))).status, 202);
    await settle();
    assert.equal(sent.length, 0, "az első rész vár");
    assert.equal((await submit(f.token, quizRound("d1b-quiz"))).status, 202);
    await waitFor("összevont levél", () => sent.length === 1);
    assert.deepEqual(sent.map((m) => m.to), [f.email]);
    // Egy pár nélkül maradt rész hét nap után: a söprő levele is a szülőé.
    sent.length = 0;
    await submit(f.token, tasksRound("d1b-late"));
    await q(`UPDATE lesson_result_pending SET created_at = now() - interval '8 days' WHERE round_id = 'd1b-late'`);
    await sweepPendingResults();
    assert.deepEqual(sent.map((m) => m.to), [f.email]);
  });

  it("D1: a félbehagyott kör levele is a szülőé", async () => {
    process.env.RESULT_PARTIAL_EMAIL = "on";
    const previous = setPartialDelay(20);
    try {
      const f = await family("d1c@example.com");
      const r = await submit(f.token, quizRound("d1c-quiz", { partial: true, startedAt: Date.now() - 60_000, lastAnsweredAt: Date.now() }));
      assert.equal((r.json as { queued?: boolean }).queued, true, r.text);
      await waitFor("félbehagyott levél", () => sent.length === 1);
      assert.deepEqual(sent.map((m) => m.to), [f.email]);
      assert.equal((await q(`SELECT 1 FROM learner_activity WHERE learner_id = $1 AND kind = 'result'`, [f.id])).length, 0, "félbehagyott kör nem eredmény");
    } finally { setPartialDelay(previous); }
  });

  it("D1 + D4: a feltöltött anyag eredménye a szülőé; az email_logs-ban nincs cím", async () => {
    const f = await family("d1d@example.com");
    const realFetch = globalThis.fetch;
    const mails: Array<{ to: string[]; subject: string }> = [];
    Object.assign(process.env, { RESEND_API_KEY: "re_test_only", RESEND_FROM_EMAIL: "WebSuli <noreply@websuli.vip>" });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (!String(input instanceof Request ? input.url : input).startsWith("https://api.resend.com")) return realFetch(input, init);
      mails.push(JSON.parse(String(init!.body)));
      return new Response(JSON.stringify({ id: "mail-1" }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    try {
      const body = { materialId: "s2d-file", subject: "Törtek", body: "Eredmény: 80%", clientId: "kliens-s2d-0001", learner: f.token };
      const r = await guest.request("POST", "/api/material-result", body);
      assert.deepEqual([r.status, r.json], [200, { success: true, delivered: 1 }], r.text);
      assert.deepEqual(mails.map((m) => m.to), [[f.email]]);
      assert.match(mails[0]!.subject, /Villám Róka/);
      // Kikapcsolva: siker a gyereknek, levél nélkül, a naplóba bekerül.
      assert.equal((await f.client.request("PATCH", "/api/player/family", { resultEmails: false })).status, 200);
      const off = await guest.request("POST", "/api/material-result", { ...body, body: "Eredmény: 90%", clientId: "kliens-s2d-0002" });
      assert.deepEqual([off.status, off.json], [200, { success: true, delivered: 0 }], off.text);
      assert.equal(mails.length, 1);
      // Vendég eredménye változatlanul az adminé.
      await guest.request("POST", "/api/material-result", { ...body, learner: undefined, body: "Eredmény: 70%", clientId: "kliens-s2d-0003" });
      assert.deepEqual(mails.at(-1)!.to, [ADMIN]);
    } finally { globalThis.fetch = realFetch; delete process.env.RESEND_API_KEY; delete process.env.RESEND_FROM_EMAIL; }
    assert.equal((await q(`SELECT 1 FROM learner_activity WHERE learner_id = $1 AND kind = 'result'`, [f.id])).length, 2);
    const logs = await q<{ recipient_email: string }>(`SELECT recipient_email FROM email_logs ORDER BY created_at`);
    assert.deepEqual(logs.map((l) => l.recipient_email).sort(), [ADMIN, "csaladi-fiok"]);
  });

  it("D2: admin-tanuló és vendég levele változatlanul az adminoké", async () => {
    const [{ id }] = await q<{ id: string }>(`INSERT INTO learners (name, grade) VALUES ('Kovács Anna', 7) RETURNING id`) as [{ id: string }];
    await submit(learnerTokenFor(id, 1)!, quizRound("d2-admin"));
    await submit(undefined, quizRound("d2-vendeg"));
    await waitFor("két admin-levél", () => sent.length === 2);
    assert.deepEqual(sent.map((m) => m.to), [ADMIN, ADMIN]);
    assert.ok(sent.every((m) => !m.html.includes("/csalad")));
  });

  it("D3: kikapcsolt levél, tiltott szülő, törölt gyerek — nincs levél, és a félretett rész lezárul", async () => {
    process.env.RESULT_COMBINED_EMAIL = "on";
    const f = await family("d3@example.com");
    await q(`UPDATE families SET result_emails = false WHERE owner_account_id = (SELECT id FROM player_accounts WHERE email = $1)`, [f.email]);
    await submit(f.token, tasksRound("d3-tasks"));
    await submit(f.token, quizRound("d3-quiz"));
    const open = () => q(`SELECT 1 FROM lesson_result_pending WHERE round_id LIKE 'd3-%' AND delivered_at IS NULL`);
    await waitFor("lezárt pár", async () => (await open()).length === 0);
    await q(`UPDATE families SET result_emails = true`);
    await q(`UPDATE player_accounts SET banned_at = now() WHERE email = $1`, [f.email]);
    assert.deepEqual(await resultRecipientsFor(f.id), { family: true, recipients: [] });
    assert.deepEqual(await resultRecipientsFor("nincs-ilyen-gyerek"), { family: true, recipients: [] });
    assert.equal(sent.length, 0);
  });

  it("D5: ha a címzett nem állapítható meg, az admin nem kap levelet; az újrapróba a szülőnek küld", async () => {
    const f = await family("d5@example.com");
    const previous = setRetryDelay(300);
    await q(`ALTER TABLE families RENAME TO families_x`);
    try {
      const graded = gradeQuiz(quiz, { [quiz[0]!.id]: quiz[0]!.correctIndex });
      assert.deepEqual(await sendLessonResult({ lessonId: LESSON, roundKey: roundKeyOf("d5"), learner: "Villám Róka", learnerId: f.id, graded }), { sent: 0, duplicate: false });
      assert.equal(sent.length, 0);
    } finally { await q(`ALTER TABLE families_x RENAME TO families`); setRetryDelay(previous); }
    await waitFor("pótolt levél", () => sent.length === 1);
    assert.equal(sent[0]!.to, f.email);
  });

  it("D6: a szülő ki- és bekapcsolja; más család érintetlen; az adatletöltésben szerepel; visszapattanás kikapcsolja", async () => {
    const mine = await family("d6@example.com"), other = await family("d6b@example.com");
    const state = async (c: Client) => ((await c.request("GET", "/api/player/family")).json as { family: { resultEmails: boolean } }).family.resultEmails;
    assert.equal(await state(mine.client), true, "alapból BE");
    for (const bad of [{}, { resultEmails: "nem" }, { resultEmails: false, extra: 1 }]) assert.equal((await mine.client.request("PATCH", "/api/player/family", bad)).status, 400);
    assert.equal((await mine.client.request("PATCH", "/api/player/family", { resultEmails: false })).status, 200);
    assert.deepEqual([await state(mine.client), await state(other.client)], [false, true]);
    const exported = (await mine.client.request("POST", "/api/player/export", {})).json as { family: { resultEmails: boolean } };
    assert.equal(exported.family.resultEmails, false);
    await dbResendWebhookStore.suppress(other.email, "bounced", "resend-1");
    assert.equal(await state(other.client), false);
  });

  it("D7: a gyerek törlése a félretett eredményeit is törli", async () => {
    process.env.RESULT_COMBINED_EMAIL = "on";
    const f = await family("d7@example.com"), keep = await family("d7b@example.com");
    await submit(f.token, tasksRound("d7-tasks"));
    await submit(keep.token, tasksRound("d7-keep"));
    await q(`INSERT INTO lesson_result_partial_handoff (lesson_id, round_id, owner_key, answered, received_at, due_at, payload) VALUES ($1, 'd7-p', 'x', 1, now(), now(), $2)`,
      [LESSON, JSON.stringify({ learnerId: f.id, pairedName: "Villám Róka" })]);
    // Más szülő próbálkozása nem töröl semmit.
    assert.equal((await keep.client.request("DELETE", `/api/player/family/children/${f.id}`, { confirm: true })).status, 404);
    assert.equal((await q(`SELECT 1 FROM lesson_result_pending WHERE round_id = 'd7-tasks'`)).length, 1);
    assert.equal((await f.client.request("DELETE", `/api/player/family/children/${f.id}`, { confirm: true })).status, 200);
    assert.deepEqual((await q(`SELECT round_id FROM lesson_result_pending WHERE round_id LIKE 'd7-%'`)).map((r) => r.round_id), ["d7-keep"]);
    assert.equal((await q(`SELECT 1 FROM lesson_result_partial_handoff WHERE round_id = 'd7-p'`)).length, 0);
  });

  it("D8: az adventi levél a szülőé, teljes becenévvel; az admin összesítőjében nem szerepel", async () => {
    const f = await family("d8@example.com");
    process.env.ADVENT_RESULT_EMAIL_MODE = "send";
    const store = createAdventStore(dbPool);
    const [row] = await q<{ id: string }>(`INSERT INTO advent_progress (season, subject_kind, subject_id, learner_id, grade, round, plan, doors, passed_at)
      VALUES (2026, 'learner', $1, $1, 3, 1, '{}', '{"1":{"1":{"attempts":[{"correct":true,"at":"2026-12-01T10:00:00Z"}]}}}', now()) RETURNING id`, [f.id]);
    assert.ok(row);
    assert.deepEqual((await adventMailReport(store, { season: 2026, phase: "catchup" })).results, []);
    assert.equal(await deliverAdventMail(store, { season: 2026, phase: "catchup" }), 1);
    assert.deepEqual(sent.map((m) => m.to), [f.email]);
    assert.match(sent[0]!.subject, /Villám Róka/);
  });
});
