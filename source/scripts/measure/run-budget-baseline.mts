/**
 * P-029 SK3a (docs/specs/2026-12-01-p029-sk3a-futaskeret.md): the run-budget baseline from the live telemetry — read only, no
 * identifiers in the output, no paid call. Per run: computed cost (`runCostUsd`) and run time; per Budapest calendar day: the sum.
 *
 * Usage (DATABASE_URL from the environment, never printed): node --import tsx scripts/measure/run-budget-baseline.mts [--json]
 */
import { withReadOnlyDb } from "../lib/read-only-db";
import { budgetBaseline, runCostUsd, type BaselineRun } from "../../shared/run-budget";
import type { RunTelemetry } from "../../shared/run-telemetry";

const rows = await withReadOnlyDb((query) => query<{ telemetry: RunTelemetry; at: string }>(
  "select output->'telemetry' as telemetry, created_at::text as at from studio_jobs where output ? 'telemetry'",
));
const runs: BaselineRun[] = rows.flatMap((r) => (r.telemetry && typeof r.telemetry.totalMs === "number" ? [{ costUsd: runCostUsd(r.telemetry), ms: r.telemetry.totalMs, at: new Date(`${r.at.replace(" ", "T")}Z`).toISOString() }] : []));
const report = budgetBaseline(runs);
if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`Futások (telemetriával, a megállt futások is): ${report.run.n}`);
  console.log(`Futásonként: átlag ${report.run.meanUsd} USD / ${report.run.meanMin} perc; p95 ${report.run.p95Usd} USD / ${report.run.p95Min} perc; max ${report.run.maxUsd} USD / ${report.run.maxMin} perc`);
  console.log(`Naponként (${report.day.n} nap, Europe/Budapest): átlag ${report.day.meanUsd} USD; p95 ${report.day.p95Usd} USD; max ${report.day.maxUsd} USD`);
}
