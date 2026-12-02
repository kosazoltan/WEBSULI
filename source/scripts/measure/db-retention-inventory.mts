// P-054 J10 step 1 (docs/specs/2026-12-02-or-j10-megorzesi-leltar.md): READ-ONLY retention inventory of the database.
// No write, no delete. Usage (source/): npx tsx scripts/measure/db-retention-inventory.mts [--out <file.json>]
// Live: bash D:/tmp/withlivedb.sh npx tsx scripts/measure/db-retention-inventory.mts (DATABASE_URL only for this process).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { withReadOnlyDb } from "../lib/read-only-db";
import { classifyRetention, type TableStat } from "./retention-lib";

const outArg = process.argv.indexOf("--out");
const day = new Date().toISOString().slice(0, 10);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const out = outArg !== -1 ? process.argv[outArg + 1] : resolve(repoRoot, "docs/measurements", `${day}-db-retention.json`);
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

const stats = await withReadOnlyDb(async (query) => {
  const tables = await query<{ table: string; rows: string; bytes: string }>(
    `SELECT relname AS table, n_live_tup::text AS rows, pg_total_relation_size(relid)::text AS bytes FROM pg_stat_user_tables WHERE schemaname = 'public'`);
  const withCreated = new Set((await query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'created_at'`)).map(r => r.table_name));
  const result: TableStat[] = [];
  for (const t of tables) {
    let new7d: number | null = null, new30d: number | null = null, oldestDays: number | null = null;
    if (withCreated.has(t.table)) {
      const [r] = await query<{ d7: string; d30: string; oldest: string | null }>(
        `SELECT count(*) FILTER (WHERE created_at > now() - interval '7 days')::text AS d7,
                count(*) FILTER (WHERE created_at > now() - interval '30 days')::text AS d30,
                floor(extract(epoch FROM now() - min(created_at)) / 86400)::text AS oldest
           FROM ${ident(t.table)}`);
      new7d = Number(r.d7); new30d = Number(r.d30); oldestDays = r.oldest === null ? null : Number(r.oldest);
    }
    result.push({ table: t.table, rows: Number(t.rows), bytes: Number(t.bytes), new7d, new30d, oldestDays });
  }
  return result;
}, { snapshot: true });

const report = classifyRetention(stats);
const mb = (b: number) => (b / 1024 / 1024).toFixed(1);
for (const r of report) {
  console.log(`${r.verdict.padEnd(20)} ${r.table.padEnd(34)} ${String(r.rows).padStart(7)} sor ${mb(r.bytes).padStart(8)} MB  +7n ${r.new7d ?? "-"}  +30n ${r.new30d ?? "-"}  legrégebbi ${r.oldestDays ?? "-"} n${r.rule ? `  — ${r.rule.rule}` : ""}`);
}
const summary = Object.fromEntries(["nő-szabály-nélkül", "nagy-szabály-nélkül", "szabály", "tartalom", "álló"].map(v => [v, report.filter(r => r.verdict === v).length]));
console.log(JSON.stringify(summary));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ measuredAt: new Date().toISOString(), mode: "read-only", summary, tables: report }, null, 1) + "\n");
console.log(`kimenet: ${out}`);
