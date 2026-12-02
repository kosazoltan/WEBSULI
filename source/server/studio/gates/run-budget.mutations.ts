/**
 * P-033 SK5a: mutation table of the run budget (P-029 SK3, `shared/run-budget.ts`). Not a `GateFn` (its input is the run's cost):
 * the runner reports the crossed alert thresholds and the trial-budget stop as problems — on the live path these only alert (D7).
 */
import { budgetAlerts, trialBudgetVerdict, type BudgetThresholds } from "../../../shared/run-budget";
import type { RunTelemetry } from "../../../shared/run-telemetry";
import type { GateMutationTable } from "./mutations";

type Input = { runUsd: number; dayUsdBefore: number; alreadySent: { run: boolean; day: boolean }; thresholds: BudgetThresholds; trialBudgetUsd?: number };
/** A telemetry whose computed cost is `usd` (uncached input only: 4 USD / million tokens). */
const telemetryOf = (usd: number) => ({ stations: { tananyag: { turns: 1, fixTurns: 0, input: Math.round((usd / 4) * 1e6), cached: 0, output: 0, ms: 0 } } }) as unknown as Pick<RunTelemetry, "stations">;

export const runBudgetMutations: GateMutationTable<Input> = {
  gate: "runBudget",
  pass: () => ({ runUsd: 6, dayUsdBefore: 40, alreadySent: { run: false, day: false }, thresholds: { runUsd: 12.07, dayUsd: 177.04 }, trialBudgetUsd: 7.5 }),
  run: (i) => {
    const alerts = budgetAlerts({ runUsd: i.runUsd, dayUsdBefore: i.dayUsdBefore, alreadySent: i.alreadySent }, i.thresholds);
    const trial = i.trialBudgetUsd === undefined ? { state: "ok" as const } : trialBudgetVerdict(telemetryOf(i.runUsd), i.trialBudgetUsd);
    const problems = [
      ...alerts.map((a) => (a === "run" ? `futásonkénti költségküszöb átlépve: ${i.runUsd.toFixed(2)} > ${i.thresholds.runUsd}` : `napi költségküszöb átlépve: ${(i.dayUsdBefore + i.runUsd).toFixed(2)} > ${i.thresholds.dayUsd}`)),
      ...(trial.state === "stop" ? [trial.reason ?? "próbakeret"] : []),
    ];
    return { ok: problems.length === 0, problems };
  },
  mutations: [
    { name: "the run cost above the per-run threshold", mutate: (i) => ({ ...i, runUsd: 12.08, trialBudgetUsd: undefined }), expectProblem: /^futásonkénti költségküszöb átlépve/ },
    { name: "the day sum above the day threshold", mutate: (i) => ({ ...i, dayUsdBefore: 172 }), expectProblem: /^napi költségküszöb átlépve/ },
    { name: "the trial run reached its hard budget", mutate: (i) => ({ ...i, runUsd: 7.5 }), expectProblem: /A próbafutás számolt költsége 7\.50 USD elérte a 7\.50 USD keretet/ },
  ],
};
