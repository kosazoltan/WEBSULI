/**
 * P-029 SK3b (docs/specs/2026-12-02-p029-sk3b-futaskeret-jelzes.md): the run budget inside the one-pass engine.
 * Owner decisions D7 / P-065: on the live path a cost threshold ONLY alerts (gate result, log line, admin mail — each threshold
 * once); the run goes on with the same calls. A hard stop exists ONLY with the measurement harness's trial budget
 * (`trialBudgetUsd`), checked BEFORE each model call.
 */
import { budgetAlerts, runBudgetThresholds, runCostUsd, trialBudgetVerdict, type BudgetThresholds } from "../../../shared/run-budget";
import type { RunGateResult, RunTelemetry } from "../../../shared/run-telemetry";
import { resolveAdminRecipients } from "../../lib/material-result";
import { isE2eMode } from "../../lib/e2e-mode";

export const BUDGET_MAIL_SUBJECT = "WEBSULI gyártás — költségküszöb átlépve";
export type BudgetAlertState = { run: boolean; day: boolean };
export type BudgetMail = { subject: string; text: string; html: string };
export type BudgetDayState = { usdBefore: number; sent: boolean };

/** The engine's budget dependencies (live: env thresholds, the day's jobs, admin mail; tests inject fakes). */
export type RunBudgetDeps = {
  thresholds?: BudgetThresholds;
  /** The cost of the day's other one-pass jobs (Budapest calendar day) and whether the day alert already went out. */
  dayState?(jobId: string | undefined): Promise<BudgetDayState>;
  notify?(mail: BudgetMail): Promise<void>;
};

export type RunBudgetGuardOptions = {
  jobId: () => string | undefined;
  snapshot: () => Pick<RunTelemetry, "stations" | "totalMs">;
  recordGate: (result: RunGateResult) => void;
  log: (message: string) => void;
  /** The flags saved on the job (`output.budgetAlert`) — a resumed run never re-sends. */
  sent: BudgetAlertState;
  trialBudgetUsd?: number;
  budget?: RunBudgetDeps;
  env?: Readonly<Record<string, string | undefined>>;
};

export type TrialCheck = { state: "ok" } | { state: "stop"; gate: "trialBudget"; reason: string };

/** The saved once-only flags of a job output (malformed → nothing sent). */
export function budgetAlertStateOf(output: unknown): BudgetAlertState {
  const raw = (output && typeof output === "object" ? (output as { budgetAlert?: unknown }).budgetAlert : undefined) as Partial<BudgetAlertState> | undefined;
  return raw && typeof raw === "object" ? { run: raw.run === true, day: raw.day === true } : { run: false, day: false };
}

/** The harness's hard budget: `MEASURE_BUDGET_USD` (a positive number), else 7.5 USD. */
export function trialBudgetFromEnv(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.MEASURE_BUDGET_USD?.trim();
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return 7.5;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 7.5;
}

const usd = (n: number) => `${n.toFixed(2)} USD`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The alert mail: which threshold, the computed cost, the threshold, the station, the elapsed time, the job id — nothing else. */
export function budgetAlertMail(kind: "run" | "day", ctx: { jobId?: string; usd: number; threshold: number; station: string; minutes: number; dayUsd?: number }): BudgetMail {
  const lines = [
    kind === "run" ? "A futásonkénti költségküszöb átlépve." : "A napi költségküszöb átlépve.",
    kind === "run" ? `Számolt futásköltség: ${usd(ctx.usd)} (küszöb: ${usd(ctx.threshold)})` : `Számolt napi összeg: ${usd(ctx.dayUsd ?? ctx.usd)} (küszöb: ${usd(ctx.threshold)}; ebből ez a futás ${usd(ctx.usd)})`,
    `Állomás: ${ctx.station}`,
    `Eddigi futásidő: ${Math.round(ctx.minutes)} perc`,
    `Job: ${ctx.jobId ?? "—"}`,
    "A gyártás megy tovább (csak jelzés).",
  ];
  return { subject: BUDGET_MAIL_SUBJECT, text: lines.join("\n"), html: `<p>${lines.map(esc).join("<br>")}</p>` };
}

/** The live notifier: every ADMIN_EMAILS / ADMIN_EMAIL recipient; no recipient → nothing; E2E mode → nothing; a send error never throws. */
export function adminBudgetNotifier(env: Readonly<Record<string, string | undefined>>, send: (subject: string, html: string, to: string) => Promise<unknown>, log?: (m: string) => void) {
  return async (mail: BudgetMail): Promise<void> => {
    if (isE2eMode(env as NodeJS.ProcessEnv)) return;
    for (const to of resolveAdminRecipients(env)) {
      try { await send(mail.subject, mail.html, to); } catch (error) { log?.(`[FUTÁSKERET] levélküldési hiba: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300)); }
    }
  };
}

/** The Budapest calendar day's midnight (as an instant) for `now` — the window of the day sum. */
export function budapestDayStart(now: Date): Date {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(now).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  const offsetMs = asUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) - offsetMs);
}

/** The guard the engine hangs on the telemetry recorder: `before` = trial budget only, `after` = alerts (never throws). */
export function createRunBudgetGuard(opts: RunBudgetGuardOptions) {
  const sent: BudgetAlertState = { ...opts.sent };
  const thresholds = opts.budget?.thresholds ?? runBudgetThresholds(opts.env ?? process.env);
  let day: Promise<BudgetDayState | null> | null = null;
  const dayState = (): Promise<BudgetDayState | null> => {
    if (!opts.budget?.dayState) return Promise.resolve(null);
    day ??= opts.budget.dayState(opts.jobId()).catch((error: unknown) => {
      opts.log(`[FUTÁSKERET] a napi összeg nem olvasható — csak a futásonkénti jelzés megy: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300));
      return null;
    });
    return day;
  };
  return {
    before(_station: string): TrialCheck {
      if (opts.trialBudgetUsd === undefined) return { state: "ok" };
      const verdict = trialBudgetVerdict(opts.snapshot(), opts.trialBudgetUsd);
      return verdict.state === "stop" ? { state: "stop", gate: "trialBudget", reason: verdict.reason ?? "próbakeret" } : { state: "ok" };
    },
    async after(station: string): Promise<Array<"run" | "day">> {
      try {
        const snap = opts.snapshot();
        const runUsd = runCostUsd(snap);
        const ds = sent.day ? null : await dayState();
        const alerts = budgetAlerts({ runUsd, dayUsdBefore: ds?.usdBefore ?? 0, alreadySent: { run: sent.run, day: sent.day || !ds || ds.sent } }, thresholds);
        for (const kind of alerts) {
          sent[kind] = true;
          const threshold = kind === "run" ? thresholds.runUsd : thresholds.dayUsd;
          const dayUsd = kind === "day" ? (ds?.usdBefore ?? 0) + runUsd : undefined;
          const mail = budgetAlertMail(kind, { jobId: opts.jobId(), usd: runUsd, threshold, station, minutes: (snap.totalMs ?? 0) / 60_000, ...(dayUsd !== undefined ? { dayUsd } : {}) });
          opts.recordGate({ gate: "runBudget", mode: "report", ok: false, problems: [mail.text.split("\n")[1]],
            metrics: { usd: Math.round(runUsd * 1e4) / 1e4, threshold, ...(dayUsd !== undefined ? { day: Math.round(dayUsd * 100) / 100 } : {}) } });
          opts.log(`[FUTÁSKERET] ${kind === "run" ? "futásonkénti" : "napi"} költségküszöb átlépve: ${usd(dayUsd ?? runUsd)} > ${usd(threshold)} (${station}) — csak jelzés`);
          try { await opts.budget?.notify?.(mail); } catch (error) { opts.log(`[FUTÁSKERET] levélküldési hiba: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300)); }
        }
        return alerts;
      } catch (error) {
        opts.log(`[FUTÁSKERET] jelzési hiba (a gyártás megy tovább): ${error instanceof Error ? error.message : String(error)}`.slice(0, 300));
        return [];
      }
    },
    sent: (): BudgetAlertState => ({ ...sent }),
  };
}
export type RunBudgetGuard = ReturnType<typeof createRunBudgetGuard>;
