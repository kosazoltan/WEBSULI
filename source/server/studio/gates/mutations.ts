/**
 * P-033 SK5a (docs/specs/2026-12-02-p033-sk5a-kapu-mutaciok.md): the shared mutation tables of the production gates. Each gate keeps
 * its table next to it (`*.mutations.ts`): a passing sample, the gate runner and at least three mutations, each with the pattern of
 * the gate's REAL problem message. `tests/gate-mutations.test.ts` runs them all and guards that no gate is left without a table.
 */
import { releaseMutations } from "./release-gate.mutations";
import { sourceCoverageMutations } from "./source-coverage-gate.mutations";
import { varietyMutations } from "./variety-gate.mutations";
import { runBudgetMutations } from "./run-budget.mutations";

export type GateMutation<I> = { name: string; mutate: (input: I) => I; expectProblem: RegExp };
export type GateMutationTable<I> = {
  gate: string;
  /** A fresh passing input on every call (mutations may change it in place). */
  pass: () => I;
  run: (input: I) => { ok: boolean; problems: string[] };
  mutations: ReadonlyArray<GateMutation<I>>;
};

/** Gates that are not `GateFn`s (different input), so they are not in the `GATE_REGISTRY` — the guard requires their tables too. */
export const NON_REGISTRY_GATES = ["runBudget"] as const;

/** A table with its input type erased: the gate name, the mutation count and a ready-to-run report. */
export type RegisteredMutationTable = { gate: string; mutations: number; report(): MutationReport };
const erase = <I>(t: GateMutationTable<I>): RegisteredMutationTable => ({ gate: t.gate, mutations: t.mutations.length, report: () => runMutationTable(t) });

export const GATE_MUTATION_TABLES: ReadonlyArray<RegisteredMutationTable> = [
  erase(releaseMutations), erase(sourceCoverageMutations), erase(varietyMutations), erase(runBudgetMutations),
];

export type MutationReport = { gate: string; passOk: boolean; passProblems: string[]; mutations: Array<{ name: string; killed: boolean; ok: boolean; problems: string[] }> };

/** A mutation is "killed" only if the gate fails AND one problem matches the expected reason (a failure for another reason survives). */
export function runMutationTable<I>(table: GateMutationTable<I>): MutationReport {
  const passed = table.run(table.pass());
  return {
    gate: table.gate, passOk: passed.ok, passProblems: passed.problems,
    mutations: table.mutations.map((m) => {
      const r = table.run(m.mutate(table.pass()));
      return { name: m.name, killed: !r.ok && r.problems.some((p) => m.expectProblem.test(p)), ok: r.ok, problems: r.problems };
    }),
  };
}
