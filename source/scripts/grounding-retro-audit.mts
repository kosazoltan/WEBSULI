/**
 * GROUNDING-RETRO-AUDIT (docs/specs/2026-12-05-grounding-retro-audit.md): today's coverage/grounding gate re-run on every
 * published lesson. 0 USD (no model call), read-only (READ ONLY transaction, always ROLLBACK). Safe to run weekly.
 *
 * Használat (élő DB, csak olvasás):
 *   bash D:/tmp/withlivedb.sh npx tsx scripts/grounding-retro-audit.mts [--out D:/tmp/grounding-audit]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { auditLesson, loadPublishedLessons, renderSummaryMd, summarizeAudit } from "../server/studio/grounding-retro-audit";

async function main(): Promise<void> {
  const a = process.argv.slice(2);
  const i = a.indexOf("--out");
  const out = i >= 0 && a[i + 1] ? a[i + 1] : "D:/tmp/grounding-audit";
  const url = process.env.DATABASE_URL;
  if (!url) { console.error("DATABASE_URL hiányzik (withlivedb.sh-val futtasd)."); process.exit(2); }
  const client = new pg.Client({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false } });
  await client.connect();
  try {
    const started = Date.now();
    const inputs = await loadPublishedLessons((text, params) => client.query(text, params as unknown[] | undefined));
    const rows = inputs.map(auditLesson);
    const summary = summarizeAudit(rows);
    const generatedAt = new Date().toISOString();
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, "eredmeny.json"), JSON.stringify({ generatedAt, summary: { ...summary, worst: summary.worst.map((r) => r.lessonId) }, lessons: rows }, null, 2));
    const md = renderSummaryMd(summary, { generatedAt });
    writeFileSync(path.join(out, "osszegzo.md"), md);
    console.log(`[grounding-audit] ${rows.length} lecke, fail ${summary.verdicts.fail}, report ${summary.verdicts.report}, pass ${summary.verdicts.pass} — ${Date.now() - started} ms; ${out}/osszegzo.md (${Buffer.byteLength(md)} B)`);
  } finally {
    await client.end();
  }
}

main().catch((err) => { console.error("[grounding-audit] hiba:", (err as Error).message); process.exit(1); });
