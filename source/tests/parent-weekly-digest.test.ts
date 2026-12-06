import { test } from "node:test";
import assert from "node:assert/strict";
import {
  digestWeek, MAX_WEAK, parentWeeklyDigestEnabled, parentWeeklyEmail, shouldRunLegacyWeeklySummary, summarizeLearner, WEAK_PERCENT,
  type DigestActivity, type DigestLearner,
} from "../shared/parent-weekly-digest";
import { parentWeeklyIdempotencyKey, recipientHash, runParentWeeklyDigest, type DigestStore } from "../server/parent-weekly-digest";

// docs/specs/2026-12-05-szuloi-heti-osszegzo.md — parent weekly digest (switch PARENT_WEEKLY_DIGEST, default OFF).

const ON = { PARENT_WEEKLY_DIGEST: "on", ADMIN_EMAILS: "szulo@example.com, Masik@Example.com" } as NodeJS.ProcessEnv;
// Sunday 2026-12-06 18:00 Europe/Budapest (CET, UTC+1) = 17:00Z.
const CUTOFF = new Date("2026-12-06T17:00:00Z");
const kristof: DigestLearner = { id: "l-k", name: "Kristóf", grade: 6 };
const marcell: DigestLearner = { id: "l-m", name: "Marcell", grade: 3 };
const at = (iso: string) => new Date(iso);
const act = (p: Partial<DigestActivity> & Pick<DigestActivity, "learnerId" | "kind">): DigestActivity =>
  ({ materialId: null, percent: null, summary: null, createdAt: at("2026-12-02T10:00:00Z"), ...p });
const url = (id: string) => `https://websuli.vip/preview/${id}`;

test("week window: Sunday 18:00 Budapest boundary (17:59:59 vs 18:00:00)", () => {
  const w = digestWeek(CUTOFF);
  assert.equal(w.key, "2026-12-06");
  assert.equal(w.start.toISOString(), "2026-11-29T17:00:00.000Z");
  assert.equal(w.end.toISOString(), "2026-12-06T17:00:00.000Z");
  assert.equal(w.label, "2026-11-29 – 2026-12-06");
  const before = digestWeek(new Date("2026-12-06T16:59:59Z"));
  assert.equal(before.key, "2026-11-29", "one second before the cutoff still belongs to the previous digest week");
  assert.equal(digestWeek(new Date("2026-12-09T08:00:00Z")).key, "2026-12-06", "mid-week runs resolve to the last closed week");
});

test("week window: DST changes keep local 18:00 (169 h in October, 167 h in March)", () => {
  const oct = digestWeek(new Date("2026-10-25T17:00:00Z"));
  assert.equal(oct.key, "2026-10-25");
  assert.equal(oct.start.toISOString(), "2026-10-18T16:00:00.000Z");
  assert.equal(oct.end.toISOString(), "2026-10-25T17:00:00.000Z");
  assert.equal((oct.end.getTime() - oct.start.getTime()) / 3_600_000, 169);
  const mar = digestWeek(new Date("2026-03-29T16:00:00Z"));
  assert.equal(mar.key, "2026-03-29");
  assert.equal(mar.start.toISOString(), "2026-03-22T17:00:00.000Z");
  assert.equal((mar.end.getTime() - mar.start.getTime()) / 3_600_000, 167);
});

test("summary: opened / completed lessons, quiz and task rounds with averages, best percent per lesson", () => {
  const week = digestWeek(CUTOFF);
  const rows: DigestActivity[] = [
    act({ learnerId: "l-k", kind: "view", materialId: "m1", summary: "Törtek" }),
    act({ learnerId: "l-k", kind: "view", materialId: "m1", summary: "Törtek" }),
    act({ learnerId: "l-k", kind: "view", materialId: "m2", summary: "Igék" }),
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 50, summary: "Törtek — Kvíz" }),
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 90, summary: "Törtek — Kvíz" }),
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 70, summary: "Törtek — Feladatok" }),
    act({ learnerId: "l-k", kind: "result", materialId: "m3", percent: null, summary: "Régi anyag" }),
    act({ learnerId: "l-m", kind: "result", materialId: "m9", percent: 10, summary: "Másé — Kvíz" }),
    act({ learnerId: "l-k", kind: "result", materialId: "m4", percent: 5, summary: "Múlt heti — Kvíz", createdAt: at("2026-11-29T16:59:59Z") }),
  ];
  const d = summarizeLearner(kristof, rows, week);
  assert.equal(d.opened, 2, "distinct opened lessons");
  assert.deepEqual(d.completed.map(c => [c.title, c.rounds, c.bestPercent]), [["Törtek", 3, 90], ["Régi anyag", 1, null]]);
  assert.deepEqual(d.quiz, { rounds: 3, avg: 70 }, "legacy results count as quiz rounds; NULL percent excluded from the average");
  assert.deepEqual(d.tasks, { rounds: 1, avg: 70 });
  assert.equal(d.empty, false);
});

test("weak lessons: best round below threshold, ascending, max 3, retaken lesson above threshold is not suggested", () => {
  const week = digestWeek(CUTOFF);
  const rows: DigestActivity[] = [
    ["a", 60], ["b", 20], ["c", 74], ["d", 40], ["e", 75], ["f", 30], ["f", 95],
  ].map(([m, p]) => act({ learnerId: "l-k", kind: "result", materialId: String(m), percent: Number(p), summary: `Lecke ${m} — Kvíz` }));
  const d = summarizeLearner(kristof, rows, week);
  assert.equal(WEAK_PERCENT, 75);
  assert.equal(MAX_WEAK, 3);
  assert.deepEqual(d.weak.map(w => [w.materialId, w.bestPercent]), [["b", 20], ["d", 40], ["a", 60]]);
  const mail = parentWeeklyEmail([d], week, url);
  assert.match(mail.html, /Mit érdemes ismételni/);
  const repeat = mail.html.slice(mail.html.indexOf("Mit érdemes ismételni"));
  assert.match(repeat, /href="https:\/\/websuli\.vip\/preview\/b"/);
  assert.doesNotMatch(repeat, /preview\/f"/, "the retaken lesson (best 95%) is listed as completed, not as a repeat suggestion");
});

test("all lessons above threshold: praise line instead of a repeat list", () => {
  const week = digestWeek(CUTOFF);
  const d = summarizeLearner(kristof, [act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 100, summary: "Törtek — Kvíz" })], week);
  assert.deepEqual(d.weak, []);
  assert.match(parentWeeklyEmail([d], week, url).html, /Minden lecke 75% fölött sikerült/);
});

test("empty week: explicit no-activity block with the pairing hint", () => {
  const week = digestWeek(CUTOFF);
  const d = summarizeLearner(marcell, [], week);
  assert.equal(d.empty, true);
  const mail = parentWeeklyEmail([d], week, url);
  assert.match(mail.subject, /^\[WebSuli\] Heti összegző — 2026-11-29 – 2026-12-06$/);
  assert.match(mail.html, /Ezen a héten nem érkezett tevékenység Marcell profiljához/);
  assert.match(mail.html, /Vendég tanuló/);
});

test("email escapes learner names and lesson titles", () => {
  const week = digestWeek(CUTOFF);
  const d = summarizeLearner({ id: "x", name: "<b>X</b>", grade: 5 },
    [act({ learnerId: "x", kind: "result", materialId: "m1", percent: 10, summary: "<script>1</script> — Kvíz" })], week);
  const html = parentWeeklyEmail([d], week, url).html;
  assert.doesNotMatch(html, /<script>|<b>X<\/b>/);
  assert.match(html, /&lt;script&gt;1&lt;\/script&gt;/);
});

test("switch: only the exact value 'on' enables; legacy weekly summary runs only while the switch is OFF", () => {
  assert.equal(parentWeeklyDigestEnabled({} as NodeJS.ProcessEnv), false);
  assert.equal(parentWeeklyDigestEnabled({ PARENT_WEEKLY_DIGEST: "true" } as NodeJS.ProcessEnv), false);
  assert.equal(parentWeeklyDigestEnabled({ PARENT_WEEKLY_DIGEST: "on" } as NodeJS.ProcessEnv), true);
  assert.equal(shouldRunLegacyWeeklySummary({} as NodeJS.ProcessEnv), true);
  assert.equal(shouldRunLegacyWeeklySummary({ PARENT_WEEKLY_DIGEST: "on" } as NodeJS.ProcessEnv), false);
});

/** In-memory store: the claim row and delivered recipient hashes per week key, plus call counters. */
function memoryStore(learners: DigestLearner[], activity: DigestActivity[]) {
  const weeks = new Map<string, Set<string>>();
  const calls = { loadLearners: 0, loadActivity: 0, deliveredFor: 0, markDelivered: 0 };
  const store: DigestStore = {
    async loadLearners() { calls.loadLearners++; return learners; },
    async loadActivity(start, end) { calls.loadActivity++; return activity.filter(a => a.createdAt >= start && a.createdAt < end); },
    async deliveredFor(week) { calls.deliveredFor++; if (!weeks.has(week.key)) weeks.set(week.key, new Set()); return [...weeks.get(week.key)!]; },
    async markDelivered(weekKey, hash) { calls.markDelivered++; weeks.get(weekKey)!.add(hash); },
  };
  return { store, weeks, calls };
}
type Sent = { subject: string; html: string; to: string; key: string };
const recorder = (fail: (to: string) => boolean = () => false) => {
  const sent: Sent[] = [];
  const send = async (subject: string, html: string, to: string, key: string) => {
    if (fail(to)) throw new Error("provider down");
    sent.push({ subject, html, to, key });
  };
  return { sent, send };
};
const rows = [act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 40, summary: "Törtek — Kvíz" })];

test("switch OFF: no store access and no email", async () => {
  const m = memoryStore([kristof], rows);
  const r = recorder();
  const out = await runParentWeeklyDigest({ now: CUTOFF, env: { ADMIN_EMAILS: "szulo@example.com" } as NodeJS.ProcessEnv, store: m.store, send: r.send });
  assert.equal(out.status, "disabled");
  assert.equal(r.sent.length, 0);
  assert.deepEqual(m.calls, { loadLearners: 0, loadActivity: 0, deliveredFor: 0, markDelivered: 0 });
});

test("one week = one email per recipient: a second run (restart) sends nothing", async () => {
  const m = memoryStore([kristof, marcell], rows);
  const r = recorder();
  const first = await runParentWeeklyDigest({ now: CUTOFF, env: ON, store: m.store, send: r.send });
  assert.equal(first.status, "sent");
  assert.equal(first.sent, 2);
  assert.deepEqual(r.sent.map(s => s.to).sort(), ["masik@example.com", "szulo@example.com"]);
  assert.equal(r.sent[0].key, parentWeeklyIdempotencyKey("2026-12-06", r.sent[0].to));
  assert.match(r.sent[0].html, /Kristóf/);
  assert.match(r.sent[0].html, /Marcell/);
  const again = await runParentWeeklyDigest({ now: new Date(CUTOFF.getTime() + 3_600_000), env: ON, store: m.store, send: r.send });
  assert.equal(again.sent, 0);
  assert.equal(again.already, 2);
  assert.equal(r.sent.length, 2, "no duplicate after restart");
  assert.deepEqual([...m.weeks.get("2026-12-06")!].sort(), [recipientHash("masik@example.com"), recipientHash("szulo@example.com")].sort());
  assert.doesNotMatch(JSON.stringify([...m.weeks.values()].map(s => [...s])), /@/, "only hashes are stored, never addresses");
});

test("partial failure: the failed recipient is retried on the next run, the delivered one is not", async () => {
  const m = memoryStore([kristof], rows);
  let down = true;
  const r = recorder(to => down && to === "masik@example.com");
  const first = await runParentWeeklyDigest({ now: CUTOFF, env: ON, store: m.store, send: r.send });
  assert.equal(first.sent, 1);
  assert.equal(first.failed, 1);
  down = false;
  const second = await runParentWeeklyDigest({ now: CUTOFF, env: ON, store: m.store, send: r.send });
  assert.equal(second.sent, 1);
  assert.deepEqual(r.sent.map(s => s.to), ["szulo@example.com", "masik@example.com"]);
  assert.equal(r.sent[0].html, r.sent[1].html, "retry content is byte-identical (closed window)");
});

test("all recipients fail: the run throws so the cron error path logs it", async () => {
  const m = memoryStore([kristof], rows);
  const r = recorder(() => true);
  await assert.rejects(runParentWeeklyDigest({ now: CUTOFF, env: ON, store: m.store, send: r.send }));
  assert.equal(m.calls.markDelivered, 0);
});

test("no recipients / no learners: nothing is sent", async () => {
  const m = memoryStore([kristof], rows);
  const r = recorder();
  const none = await runParentWeeklyDigest({ now: CUTOFF, env: { PARENT_WEEKLY_DIGEST: "on" } as NodeJS.ProcessEnv, store: m.store, send: r.send });
  assert.equal(none.status, "no-recipients");
  const m2 = memoryStore([], rows);
  const empty = await runParentWeeklyDigest({ now: CUTOFF, env: ON, store: m2.store, send: r.send });
  assert.equal(empty.status, "no-learners");
  assert.equal(r.sent.length, 0);
  assert.equal(m2.calls.deliveredFor, 0);
});

test("time-zone boundary in the run: activity at 18:00:00 Budapest goes to the next week's email", async () => {
  const edge = [
    act({ learnerId: "l-k", kind: "result", materialId: "early", percent: 10, summary: "Korai — Kvíz", createdAt: at("2026-12-06T16:59:59Z") }),
    act({ learnerId: "l-k", kind: "result", materialId: "late", percent: 10, summary: "Késői — Kvíz", createdAt: at("2026-12-06T17:00:00Z") }),
  ];
  const m = memoryStore([kristof], edge);
  const r = recorder();
  await runParentWeeklyDigest({ now: CUTOFF, env: { ...ON, ADMIN_EMAILS: "szulo@example.com" }, store: m.store, send: r.send });
  assert.match(r.sent[0].html, /Korai/);
  assert.doesNotMatch(r.sent[0].html, /Késői/);
});

// docs/specs/2026-12-06-szuloi-heti-kerdestema.md — missed question topics under "Mit érdemes ismételni".
const visibleText = (html: string) => html.replace(/<[^>]+>/g, " ")
  .replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("question topics: weak lesson lists 1–3 topics, newest round first, deduplicated, max 3", () => {
  const week = digestWeek(CUTOFF);
  const rows: DigestActivity[] = [
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 40, summary: "Törtek — Kvíz", createdAt: at("2026-12-01T10:00:00Z"),
      missedTopics: [{ topic: "Közös nevező", question: "Mennyi 1/2 + 1/3?" }, { topic: "Egyszerűsítés", question: "Egyszerűsítsd: 4/8" }] }),
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 60, summary: "Törtek — Kvíz", createdAt: at("2026-12-03T10:00:00Z"),
      missedTopics: [{ topic: "Vegyes szám", question: "Írd át: 7/4" }, { topic: "Közös nevező", question: "Mennyi 1/2 + 1/3?" }] }),
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 50, summary: "Törtek — Feladatok", createdAt: at("2026-12-04T10:00:00Z") }),
    act({ learnerId: "l-k", kind: "result", materialId: "m2", percent: 30, summary: "Igék — Kvíz", missedTopics: null }),
  ];
  const d = summarizeLearner(kristof, rows, week);
  const torte = d.weak.find(w => w.materialId === "m1");
  assert.ok(torte);
  assert.deepEqual(torte.topics, [
    { topic: "Vegyes szám", question: "Írd át: 7/4" },
    { topic: "Közös nevező", question: "Mennyi 1/2 + 1/3?" },
    { topic: "Egyszerűsítés", question: "Egyszerűsítsd: 4/8" },
  ]);
  assert.deepEqual(d.weak.find(w => w.materialId === "m2")?.topics, [], "legacy / NULL row → no topic list");
});

test("question topics: email HTML and visible text show lesson → topics, escaped; lessons without topics keep the plain line", () => {
  const week = digestWeek(CUTOFF);
  const rows: DigestActivity[] = [
    act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 40, summary: "Törtek — Kvíz",
      missedTopics: [{ topic: "Közös <nevező>", question: "Mennyi 1/2 + 1/3?" }, { topic: null, question: "Melyik \"tört\" nagyobb?" }] }),
    act({ learnerId: "l-k", kind: "result", materialId: "m2", percent: 30, summary: "Igék — Kvíz" }),
  ];
  const html = parentWeeklyEmail([summarizeLearner(kristof, rows, week)], week, url).html;
  const repeat = html.slice(html.indexOf("Mit érdemes ismételni"));
  assert.doesNotMatch(repeat, /<nevező>/, "topic text is escaped");
  assert.match(repeat, /<li><a href="https:\/\/websuli\.vip\/preview\/m1">Törtek<\/a> — legjobb eredmény: <strong>40%<\/strong><ul class="topics">/);
  assert.match(repeat, /<li><strong>Közös &lt;nevező&gt;<\/strong>: „Mennyi 1\/2 \+ 1\/3\?”<\/li>/);
  assert.match(repeat, /<li>„Melyik &quot;tört&quot; nagyobb\?”<\/li>/, "topic-less entry shows only the question snippet");
  const text = visibleText(repeat);
  assert.match(text, /Törtek — legjobb eredmény: 40% Közös <nevező> : „Mennyi 1\/2 \+ 1\/3\?” „Melyik "tört" nagyobb\?”/);
  assert.match(text, /Igék — legjobb eredmény: 30%/);
  assert.equal((repeat.match(/<ul class="topics">/g) ?? []).length, 1, "the lesson without stored topics gets no nested list");
});

test("question topics: the child's answer never reaches the email even if a stored row carries foreign keys", () => {
  const week = digestWeek(CUTOFF);
  const tainted = [{ topic: "Közös nevező", question: "Mennyi 1/2 + 1/3?", picked: "GYEREK-VALASZA-XYZ", correct: "5/6" }] as unknown as DigestActivity["missedTopics"];
  const rows: DigestActivity[] = [act({ learnerId: "l-k", kind: "result", materialId: "m1", percent: 40, summary: "Törtek — Kvíz", missedTopics: tainted })];
  const d = summarizeLearner(kristof, rows, week);
  assert.deepEqual(d.weak[0].topics, [{ topic: "Közös nevező", question: "Mennyi 1/2 + 1/3?" }]);
  const html = parentWeeklyEmail([d], week, url).html;
  assert.doesNotMatch(html, /GYEREK-VALASZA-XYZ|5\/6/);
});
