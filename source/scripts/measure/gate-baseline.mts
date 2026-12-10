/**
 * P-033 SK5b (docs/specs/2026-12-02-p033-sk5b-kapu-alapvonal.md): the gate baseline on what is published TODAY — read only (one
 * REPEATABLE READ snapshot, ROLLBACK), no paid call, no identifier / title / heading in the output.
 *
 *  - release: every published lesson (latest published version per material)
 *  - variety: published lessons whose run had the program-assigned section shapes (the live path judges only those)
 *  - sourceCoverage: published lessons whose map has a source-visual inventory (skips from the run's outline)
 *  - runBudget: every run's telemetry, alerted like the live path (`budgetAlerts`, per run + once per Budapest day)
 *
 * Usage (from source/; DATABASE_URL from the environment, never printed):
 *   node --import tsx scripts/measure/gate-baseline.mts [--json] [--out <file.json>]
 */
import { writeFileSync } from "node:fs";
import { withReadOnlyDb } from "../lib/read-only-db";
import { releaseGate } from "../../server/studio/gates/release-gate";
import { varietyGate, type PlannedShape } from "../../server/studio/gates/variety-gate";
import { sourceCoverageGate } from "../../server/studio/gates/source-coverage-gate";
import { openerAgnosticVerdict, releaseRulesOf, runBudgetVerdicts, summarizeGate, type GateSummary } from "../../server/studio/gates/baseline";
import type { GateLesson, GateResult } from "../../server/studio/gates/types";
import { runCostUsd, RUN_BUDGET_ALERT } from "../../shared/run-budget";
import type { RunTelemetry } from "../../shared/run-telemetry";
import { visualsOfSourceFiles, type SkippedSourceVisual } from "../../shared/source-visuals";

type Outline = { sections?: Array<{ plannedBlocks?: string[]; tryKind?: unknown }>; skippedVisuals?: SkippedSourceVisual[] };
type LessonRow = { json: GateLesson | null; source_files: unknown; outline: Outline | null; assigned: boolean | null; bank_rules: { version?: string; fingerprint?: string } | null };
type RunRow = { telemetry: RunTelemetry | null; at: string };

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

const { lessons, runs } = await withReadOnlyDb(async (query) => ({
  lessons: await query<LessonRow>(
    "WITH p AS (SELECT DISTINCT ON (coalesce(l.html_file_id, l.id)) l.id, l.json, l.map_id FROM lessons l WHERE l.published_at IS NOT NULL " +
    "ORDER BY coalesce(l.html_file_id, l.id), l.version DESC, l.published_at DESC) " +
    "SELECT p.json, km.source_files, j.output->'outline' AS outline, (j.output ? 'sectionShapes') AS assigned, " +
    "j.output->'bankRules' AS bank_rules FROM p LEFT JOIN knowledge_maps km ON km.id = p.map_id " +
    "LEFT JOIN LATERAL (SELECT output FROM studio_jobs WHERE lesson_id = p.id ORDER BY created_at DESC LIMIT 1) j ON true"),
  runs: await query<RunRow>(`SELECT output->'telemetry' AS telemetry, to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at FROM studio_jobs WHERE output ? 'telemetry'`),
}), { snapshot: true });

// Review #807 (C2): the release gate runs on EVERY fetched published lesson (its schema check fails a missing / non-array
// `sections`); the structural pre-filter only feeds the variety and source-coverage gates.
const usable = lessons.filter((r): r is LessonRow & { json: GateLesson } => Array.isArray(r.json?.sections));
const safe = (gate: string, fn: () => GateResult): GateResult => {
  try { return fn(); } catch (error) { return { gate, ok: false, problems: [`a kapu hibát dobott: ${error instanceof Error ? error.name : "ismeretlen"}`], metrics: {} }; }
};

const release = lessons.map((r) => safe("release", () => releaseGate({ lesson: r.json as GateLesson, visuals: [], ...releaseRulesOf(r.bank_rules) })));

// Review #807 (C1): judged with 0 and 2 opener blocks; a differing verdict is not decidable → counted apart, not in the denominator.
const varietyAll = usable.filter((r) => r.assigned && r.outline?.sections?.some((s) => s.plannedBlocks?.length)).map((r) => {
  const planned = r.outline!.sections!.map((s): PlannedShape | undefined => (s.plannedBlocks?.length
    ? { blocks: s.plannedBlocks, ...(typeof s.tryKind === "string" ? { tryKind: s.tryKind } : {}) } : undefined));
  const visuals = visualsOfSourceFiles(r.source_files);
  return openerAgnosticVerdict((openerBlocks) => safe("variety", () => varietyGate({ lesson: r.json, visuals, planned, openerBlocks })));
});
const variety = varietyAll.filter((v): v is GateResult => v !== null);
const varietyOpenerUndetermined = varietyAll.length - variety.length;

const withInventory = usable.map((r) => ({ r, visuals: visualsOfSourceFiles(r.source_files) })).filter((x) => x.visuals.length > 0);
const sourceCoverage = withInventory.map(({ r, visuals }) => safe("sourceCoverage", () => sourceCoverageGate(r.json, visuals, r.outline?.skippedVisuals ?? [])));

const runBudget = runBudgetVerdicts(runs.flatMap((r) => (r.telemetry?.stations ? [{ costUsd: runCostUsd(r.telemetry), at: r.at }] : [])), RUN_BUDGET_ALERT);

const summaries: GateSummary[] = [
  summarizeGate("release", release),
  summarizeGate("variety", variety),
  summarizeGate("sourceCoverage", sourceCoverage),
  summarizeGate("runBudget", runBudget),
];
const report = { publishedLessons: lessons.length, varietyOpenerUndetermined, runsWithTelemetry: runBudget.length, thresholds: RUN_BUDGET_ALERT, gates: summaries };

if (arg("--out")) writeFileSync(arg("--out")!, JSON.stringify(report, null, 2));
if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`Kiadott leckék: ${report.publishedLessons}; telemetriás futások: ${report.runsWithTelemetry}; variety, nyitómese-állapot nem dönthető: ${varietyOpenerUndetermined}`);
  console.log("| kapu | vizsgált | átmegy | arány |");
  console.log("|---|---:|---:|---:|");
  for (const s of summaries) console.log(`| ${s.gate} | ${s.n} | ${s.pass} | ${s.passPct === null ? "—" : `${s.passPct}%`} |`);
  for (const s of summaries) {
    if (s.topReasons.length) console.log(`\n${s.gate} — leggyakoribb bukási okok (lecke / előfordulás):\n${s.topReasons.map((t) => `- ${t.lessons} / ${t.count}: ${t.reason}`).join("\n")}`);
    if (s.topSignals.length) console.log(`${s.gate} — jelzések:\n${s.topSignals.map((t) => `- ${t.lessons} / ${t.count}: ${t.reason}`).join("\n")}`);
  }
}
