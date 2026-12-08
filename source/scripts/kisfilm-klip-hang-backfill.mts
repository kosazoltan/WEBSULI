/**
 * KISFILM-KLIP-HANG-TAROLAS (docs/specs/2026-12-06-kisfilm-klip-hang-tarolas.md): ONE-OFF backfill of `lesson_clips.voice` for the
 * clips made before the column existed — from the local serial run logs only (`hang: <provider>/<voice>` lines up to the chapter's
 * closing line), matched to the ready row by chapter AND by time (closing line within ±120 s of the row's `updated_at`). A row
 * without exactly one unambiguous event stays NULL (the re-voicers then treat it as "re-voice", as today).
 *
 * Default = DRY RUN (read-only; prints how many clips get which voice and why the rest stays unknown; decisions → --out JSON).
 * `--write` only after migrations/0052 is live (owner approval + deploy): conditional UPDATE … WHERE voice IS NULL AND updated_at = <read>.
 *
 *   bash D:/tmp/withlivedb.sh npx tsx scripts/kisfilm-klip-hang-backfill.mts [--logs <file|dir> …] [--out <json>] [--write]
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { decideBackfill, parseVoiceLog, summarizeBackfill, type BackfillRow, type VoiceLogEvent } from "./kisfilm-klip-hang-lib";

const DEFAULT_LOGS = ["D:/tmp/kisfilm-kodbol-potlas", "D:/tmp/kisfilm-aoede", "D:/tmp/hang-ujra", "D:/tmp/kisfilm-hang", "D:/tmp/kepkapu"];

function args() {
  const a = process.argv.slice(2);
  const logs: string[] = [];
  a.forEach((x, i) => { if (x === "--logs" && a[i + 1]) logs.push(a[i + 1]); });
  const out = a.includes("--out") ? a[a.indexOf("--out") + 1] : "D:/tmp/kisfilm-klip-hang/backfill.json";
  return { logs: logs.length ? logs : DEFAULT_LOGS, out, write: a.includes("--write") };
}

function logFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  if (statSync(root).isFile()) return [root];
  return readdirSync(root, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(root, d.name);
    return d.isDirectory() ? logFiles(p) : d.name.endsWith(".log") ? [p] : [];
  });
}

async function main(): Promise<void> {
  const opt = args();
  const files = opt.logs.flatMap(logFiles);
  const events: VoiceLogEvent[] = files.flatMap((f) => parseVoiceLog(readFileSync(f, "utf8"), f));
  console.log(`[hang-potlas] ${files.length} naplófájl, ${events.length} fejezet-esemény (${events.filter((e) => e.status === "ready").length} kész)`);
  if (opt.write) process.env.CLIP_DB_READ_WRITE = "1";
  const { db } = await import("../server/db");
  // `to_jsonb(...)->>'voice'`: NULL while migrations/0052 is not live — the dry run works before the deploy.
  const { rows } = await db.execute(sql`SELECT lesson_id, section_index, updated_at::text AS updated_raw, (extract(epoch FROM updated_at) * 1000)::float8 AS updated_ms,
    clip->>'kind' AS kind,
    to_jsonb(lesson_clips)->>'voice' AS voice FROM lesson_clips WHERE status = 'ready' ORDER BY updated_at`);
  const raw = rows as Array<{ lesson_id: unknown; section_index: unknown; updated_raw: unknown; updated_ms: unknown; kind: unknown; voice: unknown }>;
  const live: Array<BackfillRow & { raw: string; kind: string }> = raw.map((r) => ({
    lessonId: String(r.lesson_id), sectionIndex: Number(r.section_index), raw: String(r.updated_raw), updatedAt: Number(r.updated_ms),
    kind: r.kind === "code" ? "code" : "video", voice: typeof r.voice === "string" ? r.voice : null,
  }));
  const decisions = decideBackfill(live, events);
  const sum = summarizeBackfill(decisions);
  const byKind = (k: string) => summarizeBackfill(decisions.filter((_, i) => live[i].kind === k));
  console.log(`[hang-potlas] kész kisfilm: ${sum.total} (kódos ${byKind("code").total}, videós ${byKind("video").total})`);
  console.log(`[hang-potlas] hang szerint (kitölthető): ${JSON.stringify(sum.byVoice)}`);
  console.log(`[hang-potlas] ok szerint: ${JSON.stringify(sum.byReason)}`);
  console.log(`[hang-potlas] kódos: ${JSON.stringify(byKind("code").byVoice)} | videós: ${JSON.stringify(byKind("video").byVoice)}`);
  mkdirSync(path.dirname(opt.out), { recursive: true });
  writeFileSync(opt.out, JSON.stringify({ at: new Date().toISOString(), files, summary: sum, decisions: decisions.map((d, i) => ({ ...d, updatedAt: live[i].raw, kind: live[i].kind })) }, null, 2));
  console.log(`[hang-potlas] döntések: ${opt.out}`);
  if (!opt.write) { console.log("[hang-potlas] SZÁRAZ FUTÁS — nincs írás (élesítés: --write, csak a 0052 migráció élesítése után)"); process.exit(0); }
  const { rows: col } = await db.execute(sql`SELECT 1 FROM information_schema.columns WHERE table_name = 'lesson_clips' AND column_name = 'voice'`);
  if (!col.length) { console.error("[hang-potlas] a lesson_clips.voice oszlop még nincs (0052 nem élesedett) — nincs írás"); process.exit(1); }
  const { withClipStatementTimeout } = await import("../server/lesson-clips-db");
  let written = 0;
  for (const [i, d] of decisions.entries()) {
    if (!d.voice) continue;
    const res = await withClipStatementTimeout((tx) => tx.execute(sql`UPDATE lesson_clips SET voice = ${d.voice}
      WHERE lesson_id = ${d.lessonId} AND section_index = ${d.sectionIndex} AND status = 'ready' AND voice IS NULL AND updated_at = ${live[i].raw}::timestamptz`));
    written += Number((res as { rowCount?: number }).rowCount ?? 0);
  }
  console.log(`[hang-potlas] írva: ${written} sor`);
  process.exit(0);
}

void main().catch((error) => { console.error("[hang-potlas] hiba:", error instanceof Error ? error.message : String(error)); process.exit(1); });
