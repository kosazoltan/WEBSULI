import type { RunTelemetry } from "./run-telemetry";

/**
 * P-029 SK3a (docs/specs/2026-12-01-p029-sk3a-futaskeret.md): the run budget of one-pass lesson production — pure functions only.
 * Owner decisions D7 / P-065: a cost limit ALWAYS only alerts (the run goes on); a hard stop exists ONLY for the paid trial run
 * (`trialBudgetVerdict`, wired in SK3b through the measurement harness). The round limits keep today's values.
 */

/**
 * USD per million tokens (Opus 5.5: input 4, output 20; a cache read costs 10% of the input price; a cache write 200% — review #757:
 * the one-pass client writes with `ttl: "1h"` (`single-run/conversation.ts`), the 1-hour write is 2× input, not the 5-minute 1.25×). Old telemetry has no `cacheWrite`: its cache writes are priced as plain input (a lower bound —
 * `runCostUsdUpper` gives the upper bound with every uncached input token priced as a cache write).
 */
export const PRICE_PER_MTOK = { input: 4, cached: 0.4, cacheWrite: 8, output: 20 } as const;

const finite = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

export function opusCostUsd(input: number, cached: number, output: number, cacheWrite: number): number {
  return ((input - cached - cacheWrite) * PRICE_PER_MTOK.input + cached * PRICE_PER_MTOK.cached
    + cacheWrite * PRICE_PER_MTOK.cacheWrite + output * PRICE_PER_MTOK.output) / 1e6;
}

/** The computed cost of a run from its stations (fresh calls are already inside the stations); missing / old telemetry → 0. */
export function runCostUsd(telemetry: Pick<RunTelemetry, "stations" | "usageCost"> | null | undefined, upper = false): number {
  const metered = upper ? telemetry?.usageCost?.upperUsd : telemetry?.usageCost?.usd;
  if (typeof metered === "number" && Number.isFinite(metered) && metered >= 0) return metered;
  const stations = telemetry && typeof telemetry === "object" && telemetry.stations && typeof telemetry.stations === "object" ? Object.values(telemetry.stations) : [];
  let usd = 0;
  for (const s of stations) {
    const input = finite(s?.input), cached = Math.min(finite(s?.cached), input), output = finite(s?.output);
    if (!input && !output) continue;
    const cacheWrite = upper ? input - cached : Math.min(finite(s?.cacheWrite), input - cached);
    usd += opusCostUsd(input, cached, output, cacheWrite);
  }
  return usd;
}
/** The upper bound for old telemetry without `cacheWrite`: every uncached input token priced as a cache write. */
export const runCostUsdUpper = (telemetry: Pick<RunTelemetry, "stations" | "usageCost"> | null | undefined): number => runCostUsd(telemetry, true);

/** The round limits in one place — today's values, unchanged (station fix rounds, lektor rounds, bank packet attempts + rescue). */
export const RUN_ROUND_LIMITS = { stationFixRounds: 3, reviewRounds: 2, packetAttempts: 3, packetRescue: 1 } as const;

/**
 * Alert thresholds (USD): the 95th percentile of the measured live baseline (`scripts/measure/run-budget-baseline.mts`, 2026-12-01,
 * 255 runs with telemetry over 34 days: per run mean 6.58 / p95 12.07 / max 25.15 USD; per Europe/Budapest day mean 49.33 / p95
 * 177.04 / max 894.38 USD). That telemetry has no cache-write split, so these are lower bounds; the upper bound (every uncached input
 * token a cache write) is run p95 15.44 / day p95 227.24 USD. The lower bound is kept: an alert only informs, a few extra alerts are
 * cheaper than missed ones. Overridable with `RUN_BUDGET_ALERT_USD` / `RUN_BUDGET_ALERT_DAY_USD`.
 */
export const RUN_BUDGET_ALERT = { runUsd: 12.07, dayUsd: 177.04 } as const;
/** GYARTAS-TOBB-LECKE: the same measured live baseline as a per-lesson cost estimate (mean / p95 USD per production run). */
export const RUN_COST_BASELINE = { meanUsd: 6.58, p95Usd: RUN_BUDGET_ALERT.runUsd } as const;
export type BudgetThresholds = { runUsd: number; dayUsd: number };

const positive = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || !/^\d+(\.\d+)?$/.test(raw.trim())) return fallback;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
export function runBudgetThresholds(env: Readonly<Record<string, string | undefined>>): BudgetThresholds {
  return { runUsd: positive(env.RUN_BUDGET_ALERT_USD, RUN_BUDGET_ALERT.runUsd), dayUsd: positive(env.RUN_BUDGET_ALERT_DAY_USD, RUN_BUDGET_ALERT.dayUsd) };
}

/** The thresholds crossed NOW (each once: per run, and per day when the day's sum including this run goes above the day threshold). */
export function budgetAlerts(input: { runUsd: number; dayUsdBefore: number; alreadySent: { run: boolean; day: boolean } }, thresholds: BudgetThresholds): Array<"run" | "day"> {
  const alerts: Array<"run" | "day"> = [];
  if (!input.alreadySent.run && input.runUsd > thresholds.runUsd) alerts.push("run");
  if (!input.alreadySent.day && input.dayUsdBefore + input.runUsd > thresholds.dayUsd) alerts.push("day");
  return alerts;
}

/** ONLY for the paid trial run: stop before the next model call once the computed cost has reached the hard budget. */
export function trialBudgetVerdict(telemetry: Pick<RunTelemetry, "stations" | "usageCost"> | null | undefined, hardStopUsd: number): { state: "ok" | "stop"; reason?: string } {
  const usd = runCostUsd(telemetry);
  // Review #757: the unrounded cost is compared (7.498 USD is still under a 7.50 budget); only the message is rounded. The tiny
  // tolerance absorbs float noise of the token sum (e.g. 7.5 computed as 7.499999999).
  if (usd < hardStopUsd - 1e-9) return { state: "ok" };
  return { state: "stop", reason: `A próbafutás számolt költsége ${usd.toFixed(2)} USD elérte a ${hardStopUsd.toFixed(2)} USD keretet — a következő modellhívás nem indul.` };
}

export type BaselineRun = { costUsd: number; ms: number; at: string };
const round2 = (n: number) => Math.round(n * 100) / 100;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** Nearest-rank percentile. */
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.max(0, Math.ceil((p / 100) * s.length) - 1)] : 0; };
const budapestDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" });

/** The baseline for the thresholds: per run (cost, minutes) and per Budapest calendar day — mean, p95, max. No identifiers. */
export function budgetBaseline(runs: ReadonlyArray<BaselineRun>) {
  const costs = runs.map((r) => r.costUsd), mins = runs.map((r) => r.ms / 60_000);
  const byDay = new Map<string, { runs: number; usd: number }>();
  for (const r of runs) {
    const day = budapestDay.format(new Date(r.at));
    const d = byDay.get(day) ?? { runs: 0, usd: 0 };
    d.runs++; d.usd += r.costUsd;
    byDay.set(day, d);
  }
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, d]) => ({ day, runs: d.runs, usd: round2(d.usd) }));
  const daySums = days.map((d) => d.usd);
  return {
    run: { n: runs.length, meanUsd: round2(mean(costs)), p95Usd: round2(pct(costs, 95)), maxUsd: round2(Math.max(0, ...costs)), meanMin: round2(mean(mins)), p95Min: round2(pct(mins, 95)), maxMin: round2(Math.max(0, ...mins)) },
    day: { n: days.length, meanUsd: round2(mean(daySums)), p95Usd: round2(pct(daySums, 95)), maxUsd: round2(Math.max(0, ...daySums)) },
    days,
  };
}
