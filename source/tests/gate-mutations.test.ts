import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { GATE_MUTATION_TABLES, NON_REGISTRY_GATES, runMutationTable, type GateMutationTable } from "../server/studio/gates/mutations";
import { GATE_REGISTRY } from "../server/studio/gates/types";

/*
 * P-033 SK5a (docs/specs/2026-12-02-p033-sk5a-kapu-mutaciok.md): every production gate has a mutation table next to it
 * (`server/studio/gates/*.mutations.ts`, ≥ 3 mutations); each mutation must be caught WITH the expected reason, the passing sample
 * must pass. The guard loads every `*-gate.ts` module, so a newly registered gate without a table fails this test.
 */

const GATES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "server", "studio", "gates");

test("SK5a guard: every registered gate and every non-registry gate has a mutation table with at least 3 mutations", async () => {
  for (const f of readdirSync(GATES_DIR).filter((n) => /-gate\.ts$/.test(n))) await import(pathToFileURL(join(GATES_DIR, f)).href);
  const required = [...new Set([...Object.keys(GATE_REGISTRY), ...NON_REGISTRY_GATES])].sort();
  assert.ok(required.includes("release") && required.includes("sourceCoverage") && required.includes("variety") && required.includes("runBudget"), required.join(","));
  const tables = new Map(GATE_MUTATION_TABLES.map((t) => [t.gate, t] as const));
  const missing = required.filter((g) => !tables.has(g));
  assert.deepEqual(missing, [], `gate(s) without a mutation table: ${missing.join(", ")}`);
  for (const g of required) assert.ok(tables.get(g)!.mutations.length >= 3, `${g}: ${tables.get(g)!.mutations.length} mutation(s), at least 3 required`);
});

for (const table of GATE_MUTATION_TABLES) {
  test(`SK5a ${table.gate}: the passing sample passes, every mutation is caught with the expected reason`, () => {
    const report = runMutationTable(table as GateMutationTable<unknown>);
    assert.equal(report.passOk, true, `${table.gate} pass sample: ${report.passProblems.join(" | ")}`);
    const survived = report.mutations.filter((m) => !m.killed);
    assert.deepEqual(survived.map((m) => `${m.name}: ok=${m.ok} ${m.problems.join(" | ").slice(0, 200)}`), []);
  });
}

test("SK5a self-check: a gate that ignores a mutation makes the runner fail (the runner is not always green)", () => {
  const inert: GateMutationTable<{ x: number }> = {
    gate: "inert", pass: () => ({ x: 1 }), run: () => ({ ok: true, problems: [] }),
    mutations: [{ name: "x → 2", mutate: (i) => ({ ...i, x: 2 }), expectProblem: /x/ }],
  };
  const report = runMutationTable(inert as GateMutationTable<unknown>);
  assert.equal(report.mutations[0].killed, false);
  const wrongReason: GateMutationTable<{ x: number }> = { ...inert, run: (i) => (i.x === 1 ? { ok: true, problems: [] } : { ok: false, problems: ["something else"] }) };
  assert.equal(runMutationTable(wrongReason as GateMutationTable<unknown>).mutations[0].killed, false, "caught for the wrong reason = survived");
});
