/**
 * Parent weekly digest (docs/specs/2026-12-05-szuloi-heti-osszegzo.md): pure part — the Europe/Budapest digest week
 * (Sunday 18:00 → Sunday 18:00, half-open), per-learner aggregation from `learner_activity` rows and the escaped email.
 * Switch: `PARENT_WEEKLY_DIGEST=on` (any other value or absence = OFF), read fresh on every run.
 */
export const PARENT_WEEKLY_REPORT_TYPE = "parent-weekly";
/** A completed lesson whose best round is below this percent is suggested for repetition. */
export const WEAK_PERCENT = 75;
/** At most this many lessons are suggested per learner. */
export const MAX_WEAK = 3;
const TZ = "Europe/Budapest";
import { MAX_MISSED_TOPICS, sanitizeMissedTopics, type MissedTopic } from "./missed-topics";
const CUTOFF_HOUR = 18;

export const parentWeeklyDigestEnabled = (env: NodeJS.ProcessEnv = process.env) => env.PARENT_WEEKLY_DIGEST === "on";
/** While the digest is ON, the legacy S4 weekly summary cron run is skipped (no two weekly emails at the same time). */
export const shouldRunLegacyWeeklySummary = (env: NodeJS.ProcessEnv = process.env) => !parentWeeklyDigestEnabled(env);

export type DigestWeek = { key: string; start: Date; end: Date; label: string };
export type DigestLearner = { id: string; name: string; grade: number };
export type DigestActivity = { learnerId: string; materialId: string | null; kind: "view" | "result"; percent: number | null; summary: string | null; createdAt: Date;
  /** SZULOI-HETI-KERDESTEMA: the round's stored missed question topics (NULL on legacy rows / task rounds). */
  missedTopics?: MissedTopic[] | null };
/** `topics`: the lesson's missed question topics this week — newest round first, unique, at most 3. */
export type DigestLesson = { title: string; materialId: string | null; rounds: number; bestPercent: number | null; topics: MissedTopic[] };
export type DigestRounds = { rounds: number; avg: number | null };
export type LearnerDigest = { name: string; grade: number; opened: number; completed: DigestLesson[]; quiz: DigestRounds; tasks: DigestRounds; weak: DigestLesson[]; empty: boolean };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23",
});
function localParts(instant: Date) {
  const p = Object.fromEntries(partsFormat.formatToParts(instant).map(x => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second), weekday: WEEKDAYS.indexOf(p.weekday) };
}
function offsetMs(instant: Date): number {
  const p = localParts(instant);
  return Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute, p.second) - Math.floor(instant.getTime() / 1000) * 1000;
}
/** The UTC instant of `hour`:00 local Budapest time on the calendar day `iso` (DST-safe; 18:00 is never in a DST gap). */
function zonedHour(iso: string, hour: number): Date {
  const [y, m, d] = iso.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, hour);
  let t = guess - offsetMs(new Date(guess));
  t = guess - offsetMs(new Date(t));
  return new Date(t);
}
function shiftDay(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
const pad = (n: number) => String(n).padStart(2, "0");

/** The last closed digest week at `now`: it ends at the latest Sunday 18:00 (Budapest) not after `now`; `key` = that Sunday. */
export function digestWeek(now: Date): DigestWeek {
  const p = localParts(now);
  let endDay = shiftDay(`${p.y}-${pad(p.m)}-${pad(p.d)}`, -p.weekday);
  let end = zonedHour(endDay, CUTOFF_HOUR);
  if (end.getTime() > now.getTime()) { endDay = shiftDay(endDay, -7); end = zonedHour(endDay, CUTOFF_HOUR); }
  const startDay = shiftDay(endDay, -7);
  return { key: endDay, start: zonedHour(startDay, CUTOFF_HOUR), end, label: `${startDay} – ${endDay}` };
}

const QUIZ_SUFFIX = " — Kvíz";
const TASKS_SUFFIX = " — Feladatok";
function classify(summary: string | null): { kind: "quiz" | "tasks"; title: string } {
  const s = (summary ?? "").trim();
  if (s.endsWith(TASKS_SUFFIX)) return { kind: "tasks", title: s.slice(0, -TASKS_SUFFIX.length).trim() || "Tananyag" };
  if (s.endsWith(QUIZ_SUFFIX)) return { kind: "quiz", title: s.slice(0, -QUIZ_SUFFIX.length).trim() || "Tananyag" };
  // Legacy materials (routes.ts material-result) record the material title only — counted as a quiz-like round.
  return { kind: "quiz", title: s || "Tananyag" };
}
function rounds(percents: Array<number | null>): DigestRounds {
  const known = percents.filter((p): p is number => typeof p === "number");
  return { rounds: percents.length, avg: known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : null };
}

/** Aggregates one learner's activity inside the digest week (half-open window). */
export function summarizeLearner(learner: DigestLearner, activity: readonly DigestActivity[], week: DigestWeek): LearnerDigest {
  const mine = activity
    .filter(a => a.learnerId === learner.id && a.createdAt.getTime() >= week.start.getTime() && a.createdAt.getTime() < week.end.getTime())
    .map((a, i) => ({ a, i }))
    .sort((x, y) => x.a.createdAt.getTime() - y.a.createdAt.getTime() || x.i - y.i)
    .map(x => x.a);
  const opened = new Set(mine.filter(a => a.kind === "view").map(a => a.materialId ?? `t:${a.summary ?? ""}`));
  const results = mine.filter(a => a.kind === "result")
    .map(a => ({ ...classify(a.summary), materialId: a.materialId, percent: a.percent, missed: sanitizeMissedTopics(a.missedTopics) ?? [] }));
  const lessons = new Map<string, DigestLesson>();
  const keyOf = (r: { materialId: string | null; title: string }) => r.materialId ?? `t:${r.title}`;
  for (const r of results) {
    const lesson = lessons.get(keyOf(r)) ?? { title: r.title, materialId: r.materialId, rounds: 0, bestPercent: null, topics: [] };
    lesson.rounds++;
    if (typeof r.percent === "number") lesson.bestPercent = Math.max(lesson.bestPercent ?? r.percent, r.percent);
    lessons.set(keyOf(r), lesson);
  }
  // Newest round first: `results` is chronological, so walking it backwards keeps the latest occurrence of a topic in front.
  for (const r of [...results].reverse()) {
    const topics = lessons.get(keyOf(r))!.topics;
    for (const t of r.missed) if (topics.length < MAX_MISSED_TOPICS && !topics.some(x => x.question === t.question)) topics.push(t);
  }
  const completed = [...lessons.values()];
  const weak = completed
    .filter(l => l.bestPercent !== null && l.bestPercent < WEAK_PERCENT)
    .sort((a, b) => (a.bestPercent ?? 0) - (b.bestPercent ?? 0))
    .slice(0, MAX_WEAK);
  return {
    name: learner.name, grade: learner.grade, opened: opened.size, completed,
    quiz: rounds(results.filter(r => r.kind === "quiz").map(r => r.percent)),
    tasks: rounds(results.filter(r => r.kind === "tasks").map(r => r.percent)),
    weak, empty: opened.size === 0 && results.length === 0,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const pct = (p: number | null) => (p === null ? "—" : `${p}%`);
const PAIRING_HINT = "A rendszer csak a párosított eszközön végzett munkát látja — a nem párosított eszközről érkező eredmény „Vendég tanuló” néven jön.";

function lessonLink(l: DigestLesson, urlOf: (materialId: string) => string): string {
  return l.materialId ? `<a href="${esc(urlOf(l.materialId))}">${esc(l.title)}</a>` : esc(l.title);
}

/** SZULOI-HETI-KERDESTEMA: the lesson's missed question topics (section heading + question snippet); none → nothing. */
function topicList(topics: readonly MissedTopic[]): string {
  if (!topics.length) return "";
  return `<ul class="topics">${topics.map(t => `<li>${t.topic ? `<strong>${esc(t.topic)}</strong>: ` : ""}„${esc(t.question)}”</li>`).join("")}</ul>`;
}

function learnerBlock(d: LearnerDigest, urlOf: (materialId: string) => string): string {
  const head = `<h3>${esc(d.name)} (${d.grade}. évfolyam)</h3>`;
  if (d.empty) return `${head}<p><em>Ezen a héten nem érkezett tevékenység ${esc(d.name)} profiljához.</em> ${esc(PAIRING_HINT)}</p>`;
  const counts = `<p>Megnyitott leckék: <strong>${d.opened}</strong> · Elvégzett leckék: <strong>${d.completed.length}</strong></p>`
    + `<p>Kvízkörök: <strong>${d.quiz.rounds}</strong> (átlag ${pct(d.quiz.avg)}) · Feladatkörök: <strong>${d.tasks.rounds}</strong> (átlag ${pct(d.tasks.avg)})</p>`;
  const done = d.completed.length
    ? `<ul>${d.completed.map(l => `<li>${lessonLink(l, urlOf)} — ${l.rounds} kör, legjobb: <strong>${pct(l.bestPercent)}</strong></li>`).join("")}</ul>`
    : "<p><em>Ezen a héten leckét megnyitott, de eredményt nem küldött be.</em></p>";
  let repeat = "";
  if (d.weak.length) {
    repeat = `<h4>Mit érdemes ismételni</h4><ul>${d.weak.map(l => `<li>${lessonLink(l, urlOf)} — legjobb eredmény: <strong>${pct(l.bestPercent)}</strong>${topicList(l.topics)}</li>`).join("")}</ul>`;
  } else if (d.completed.some(l => l.bestPercent !== null)) {
    repeat = `<p>Minden lecke ${WEAK_PERCENT}% fölött sikerült — ügyes hét!</p>`;
  }
  return head + counts + done + repeat;
}

/** The parent weekly digest email (all learners in one email); every dynamic text is escaped. */
export function parentWeeklyEmail(digests: readonly LearnerDigest[], week: DigestWeek, urlOf: (materialId: string) => string): { subject: string; html: string } {
  return {
    subject: `[WebSuli] Heti összegző — ${week.label}`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5"><h2>Heti összegző — ${esc(week.label)}</h2>`
      + `<p>Az elmúlt hét (vasárnap 18:00-tól vasárnap 18:00-ig) tanulása tanulónként. Az „ismétlésre javasolt” leckék legjobb eredménye ${WEAK_PERCENT}% alatt maradt; alattuk a héten elhibázott kérdések témái (fejezet és a kérdés eleje — a gyerek válasza nélkül).</p>`
      + `${digests.map(d => learnerBlock(d, urlOf)).join("<hr>")}</div>`,
  };
}
