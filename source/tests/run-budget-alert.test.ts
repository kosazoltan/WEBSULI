import test from "node:test";
import assert from "node:assert/strict";
import {
  adminBudgetNotifier, BUDGET_MAIL_SUBJECT, budapestDayStart, budgetAlertMail, budgetAlertStateOf, createRunBudgetGuard, trialBudgetFromEnv,
  type RunBudgetGuardOptions,
} from "../server/studio/single-run/budget-alert";
import type { RunGateResult, RunTelemetry } from "../shared/run-telemetry";

/* P-029 SK3b (docs/specs/2026-12-02-p029-sk3b-futaskeret-jelzes.md): the run-budget guard — alert only (gateResult, log, admin
   mail, once per threshold), a hard stop ONLY with the trial budget of the measurement harness. */

/** A telemetry whose computed cost is exactly `usd` (uncached input at 4 USD / M). */
const telemetryOf = (usd: number) => ({ totalMs: 120_000, stations: { tananyag: { turns: 1, fixTurns: 0, input: Math.round((usd / 4) * 1e6), cached: 0, output: 0, ms: 0 } } }) as unknown as RunTelemetry;

function guardWith(usd: { value: number }, over: Partial<RunBudgetGuardOptions> = {}) {
  const gates: RunGateResult[] = [], logs: string[] = [], mails: Array<{ subject: string; text: string; html: string }> = [];
  const guard = createRunBudgetGuard({
    jobId: () => "job-42", snapshot: () => telemetryOf(usd.value), recordGate: (g) => gates.push(g), log: (m) => logs.push(m),
    sent: { run: false, day: false },
    budget: { thresholds: { runUsd: 10, dayUsd: 100 }, notify: async (m) => { mails.push(m); } },
    ...over,
  });
  return { guard, gates, logs, mails };
}

test("over the run threshold: one runBudget gate result (report), one log line, one mail — and never again", async () => {
  const usd = { value: 10.01 };
  const { guard, gates, logs, mails } = guardWith(usd);
  assert.deepEqual(await guard.after("tananyag"), ["run"]);
  assert.equal(gates.length, 1);
  assert.equal(gates[0].gate, "runBudget");
  assert.equal(gates[0].mode, "report");
  assert.equal(gates[0].ok, false);
  assert.equal(gates[0].metrics.threshold, 10);
  assert.ok(Math.abs(Number(gates[0].metrics.usd) - 10.01) < 0.001);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].subject, BUDGET_MAIL_SUBJECT);
  assert.ok(logs.some((l) => /költségküszöb/.test(l)), logs.join("\n"));
  usd.value = 20;
  assert.deepEqual(await guard.after("tananyag"), []);
  assert.equal(mails.length, 1, "once per run");
  assert.deepEqual(guard.sent(), { run: true, day: false });
});

test("under the threshold: nothing; already sent (resumed run): nothing", async () => {
  assert.deepEqual(await guardWith({ value: 9.99 }).guard.after("x"), []);
  const resumed = guardWith({ value: 50 }, { sent: { run: true, day: false } });
  assert.deepEqual(await resumed.guard.after("x"), []);
  assert.equal(resumed.mails.length, 0);
});

test("day threshold: crossed once with the day's earlier jobs; already sent that day → nothing; day query error → run alert only", async () => {
  const day = (state: () => Promise<{ usdBefore: number; sent: boolean }>) => ({ thresholds: { runUsd: 1000, dayUsd: 100 }, dayState: state, notify: async () => {} });
  let queries = 0;
  const a = guardWith({ value: 4 }, { budget: day(async () => { queries++; return { usdBefore: 97, sent: false }; }) });
  assert.deepEqual(await a.guard.after("x"), ["day"]);
  assert.deepEqual(await a.guard.after("x"), []);
  assert.equal(queries, 1, "the day state is read once per run");
  assert.equal(a.gates[0].metrics.day, 101);
  const sentToday = guardWith({ value: 4 }, { budget: day(async () => ({ usdBefore: 97, sent: true })) });
  assert.deepEqual(await sentToday.guard.after("x"), []);
  const failing = guardWith({ value: 2000 }, { budget: { ...day(async () => { throw new Error("db down"); }) } });
  assert.deepEqual(await failing.guard.after("x"), ["run"]);
  assert.ok(failing.logs.some((l) => /napi összeg/.test(l) && /db down/.test(l)), failing.logs.join("\n"));
});

test("a failing mail sender never throws; the alert still counts as sent", async () => {
  const g = guardWith({ value: 11 }, { budget: { thresholds: { runUsd: 10, dayUsd: 100 }, notify: async () => { throw new Error("resend 500"); } } });
  assert.deepEqual(await g.guard.after("x"), ["run"]);
  assert.ok(g.logs.some((l) => /resend 500/.test(l)));
  assert.deepEqual(g.guard.sent(), { run: true, day: false });
});

test("trial budget: only with trialBudgetUsd; 7.49 → ok, 7.50 → stop with a reason", () => {
  assert.deepEqual(guardWith({ value: 500 }).guard.before("x"), { state: "ok" });
  assert.deepEqual(guardWith({ value: 7.49 }, { trialBudgetUsd: 7.5 }).guard.before("x"), { state: "ok" });
  const stop = guardWith({ value: 7.5 }, { trialBudgetUsd: 7.5 }).guard.before("x");
  assert.equal(stop.state, "stop");
  assert.equal(stop.state === "stop" && stop.gate, "trialBudget");
  assert.match(stop.state === "stop" ? stop.reason : "", /7\.50 USD/);
});

test("the mail: subject, threshold, cost, station, job id — no mailto, no lesson text", () => {
  const m = budgetAlertMail("run", { jobId: "job-42", usd: 12.345, threshold: 12.07, station: "gyakorlóbank", minutes: 18.4 });
  assert.equal(m.subject, "WEBSULI gyártás — költségküszöb átlépve");
  for (const part of ["futásonkénti", "12.35 USD", "12.07 USD", "gyakorlóbank", "job-42", "18 perc"]) assert.ok(m.text.includes(part), `${part} in ${m.text}`);
  assert.ok(m.html.includes("job-42"));
  assert.doesNotMatch(m.text + m.html, /mailto:/i);
  const d = budgetAlertMail("day", { jobId: "job-42", usd: 4, threshold: 100, station: "x", minutes: 1, dayUsd: 101 });
  assert.ok(d.text.includes("napi") && d.text.includes("101.00 USD"));
});

test("the admin notifier: every ADMIN_EMAILS recipient; none → no send, no error; a failing send does not throw; E2E → no mail", async () => {
  const sent: string[] = [];
  const send = async (_s: string, _h: string, to: string) => { sent.push(to); return { success: true }; };
  const mail = budgetAlertMail("run", { jobId: "j", usd: 1, threshold: 0.5, station: "x", minutes: 1 });
  await adminBudgetNotifier({ ADMIN_EMAILS: "a@websuli.test, b@websuli.test" }, send)(mail);
  assert.deepEqual(sent, ["a@websuli.test", "b@websuli.test"]);
  sent.length = 0;
  await adminBudgetNotifier({}, send)(mail);
  assert.equal(sent.length, 0);
  await adminBudgetNotifier({ ADMIN_EMAILS: "a@websuli.test" }, async () => { throw new Error("x"); })(mail);
  await adminBudgetNotifier({ ADMIN_EMAILS: "a@websuli.test", WEBSULI_E2E: "1" }, send)(mail);
  assert.equal(sent.length, 0);
});

test("budapestDayStart: the Budapest midnight in UTC (winter +1, summer +2)", () => {
  assert.equal(budapestDayStart(new Date("2026-12-02T10:00:00Z")).toISOString(), "2026-12-01T23:00:00.000Z");
  assert.equal(budapestDayStart(new Date("2026-12-01T23:30:00Z")).toISOString(), "2026-12-01T23:00:00.000Z");
  assert.equal(budapestDayStart(new Date("2026-07-01T10:00:00Z")).toISOString(), "2026-06-30T22:00:00.000Z");
});

test("saved state and the harness budget: budgetAlertStateOf / trialBudgetFromEnv", () => {
  assert.deepEqual(budgetAlertStateOf({ budgetAlert: { run: true } }), { run: true, day: false });
  assert.deepEqual(budgetAlertStateOf(null), { run: false, day: false });
  assert.deepEqual(budgetAlertStateOf({ budgetAlert: "x" }), { run: false, day: false });
  assert.equal(trialBudgetFromEnv({}), 7.5);
  assert.equal(trialBudgetFromEnv({ MEASURE_BUDGET_USD: "3" }), 3);
  assert.equal(trialBudgetFromEnv({ MEASURE_BUDGET_USD: "abc" }), 7.5);
  assert.equal(trialBudgetFromEnv({ MEASURE_BUDGET_USD: "0" }), 7.5);
});
