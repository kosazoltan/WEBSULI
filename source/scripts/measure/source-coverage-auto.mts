/**
 * P-028 S3b-4 auto switch — free re-measure of the source-coverage gate (docs/specs/2026-12-02-p028-s3b4-auto-elesites.md, E1).
 * Read-only (READ ONLY transaction), no LLM: runs the main-branch `sourceCoverageGate` on the lessons published since `--since`
 * (the first live deploy containing S3b-2 / S3b-3 / SK1c / S3b-4) that have a source-visual inventory.
 *
 *   cd source && bash D:/tmp/withlivedb.sh node --import tsx scripts/measure/source-coverage-auto.mts --since <ISO> [--current report]
 * Output (one JSON line): { since, n, pass, passPct, decision: { action, reason } }
 */
import { withReadOnlyDb } from "../lib/read-only-db";
import { sourceCoverageGate } from "../../server/studio/gates/source-coverage-gate";
import type { GateLesson } from "../../server/studio/gates/types";
import { visualsOfSourceFiles, type SkippedSourceVisual } from "../../shared/source-visuals";
import { coverageSummary, decideCoverageSwitch } from "./source-coverage-auto-lib";

type Row = { json: GateLesson | null; source_files: unknown; outline: { skippedVisuals?: SkippedSourceVisual[] } | null };

const args = process.argv.slice(2);
const arg = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const since = arg("--since");
if (!since || Number.isNaN(Date.parse(since))) {
  console.error("usage: source-coverage-auto.mts --since <ISO date> [--current <mode>]");
  process.exit(2);
}

const rows = await withReadOnlyDb((query) => query<Row>(
  "WITH p AS (SELECT DISTINCT ON (coalesce(l.html_file_id, l.id)) l.id, l.json, l.map_id FROM lessons l "
  + "WHERE l.published_at IS NOT NULL AND l.published_at >= $1 "
  + "ORDER BY coalesce(l.html_file_id, l.id), l.version DESC, l.published_at DESC) "
  + "SELECT p.json, km.source_files, j.output->'outline' AS outline FROM p LEFT JOIN knowledge_maps km ON km.id = p.map_id "
  + "LEFT JOIN LATERAL (SELECT output FROM studio_jobs WHERE lesson_id = p.id ORDER BY created_at DESC LIMIT 1) j ON true",
  [new Date(since).toISOString()],
), { snapshot: true });

let gateErrors = 0;
const results = rows
  .filter((r): r is Row & { json: GateLesson } => Array.isArray(r.json?.sections))
  .map((r) => ({ r, visuals: visualsOfSourceFiles(r.source_files) }))
  .filter((x) => x.visuals.length > 0)
  .map(({ r, visuals }) => {
    try {
      return { ok: sourceCoverageGate(r.json, visuals, r.outline?.skippedVisuals ?? []).ok };
    } catch {
      gateErrors += 1;
      return { ok: false };
    }
  });
if (gateErrors) console.error(`source-coverage-auto: ${gateErrors} gate exception(s) counted as fail (data/runtime error, not a coverage miss)`);

const summary = coverageSummary(new Date(since).toISOString(), results);
const decision = decideCoverageSwitch({ current: arg("--current") ?? null, n: summary.n, pass: summary.pass });
console.log(JSON.stringify({ ...summary, decision }));
