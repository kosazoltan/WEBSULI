// ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md) — one-off application of owner-decided card subjects
// through the SAME server functions as the admin file editor: `setMaterialSubjectOverride` (PUT /api/html-files/:id/subject)
// and, only for a differing grade, `setMaterialClassroom` (PATCH /api/html-files/:id). No hand-written SQL write, no model call.
//
// Usage (source/):
//   dry (default, read-only connection):  npx tsx scripts/content-fix/apply-subject-override.mts <items.json>
//   apply (after merge + deploy of 0054):  npx tsx scripts/content-fix/apply-subject-override.mts <items.json> --apply --backup-dir <dir>
// items.json: { "decision": "...", "items": [{ "htmlFileId": "...", "title": "...", "subjectOverride": "<key>|egyeb|null", "classroom": 8 }] }
// Conditional + idempotent: the stored title must match; an item already at the target is skipped; a track member's grade is not
// moved (same guard as the admin route). The dry run predicts the card subject with the server's own `withCurriculum`.
// The running server keeps its list cache (another process): the live list shows the change within its TTL (≤ 5 min).
import fs from "node:fs";
import path from "node:path";
import { withCurriculum, type ContentLoader } from "../../server/curriculum/index";
import { isSubjectOverride } from "../../shared/subject-override";
import { subjectLabel } from "../../shared/subjects";
import { withReadOnlyDb } from "../lib/read-only-db";

type Item = { htmlFileId: string; title: string; subjectOverride: string | null; classroom?: number; reason?: string };
type Row = { id: string; title: string; classroom: number; tracks: string[]; content_type: string | null; subject_override?: string | null };
type Query = <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<R[]>;

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const itemsPath = process.argv[2];
const apply = process.argv.includes("--apply");
const backupDir = arg("backup-dir");
if (!itemsPath || itemsPath.startsWith("--")) throw new Error("usage: apply-subject-override.mts <items.json> [--apply --backup-dir <dir>]");
if (apply && !backupDir) throw new Error("--apply needs --backup-dir <dir>");
const file = JSON.parse(fs.readFileSync(itemsPath, "utf8")) as { decision?: string; items: Item[] };
if (!Array.isArray(file.items) || !file.items.length) throw new Error("Az alkalmazandó lista üres.");
for (const it of file.items) {
  if (it.subjectOverride !== null && !isSubjectOverride(it.subjectOverride)) throw new Error(`Ismeretlen tantárgy: ${it.htmlFileId} ${String(it.subjectOverride)}`);
}

/** Read-only twin of server/curriculum/load.ts `loadCurriculumContent` (same columns), so the dry prediction never writes. */
const contentLoader = (q: Query): ContentLoader => async (items) => {
  const out = new Map<string, { html?: string; lesson?: unknown }>();
  const ids = items.map((i) => i.id);
  if (!ids.length) return out;
  const lessonRows = await q<{ fileId: string; json: unknown }>(
    `SELECT DISTINCT ON (html_file_id) html_file_id AS "fileId", jsonb_build_object('sections', json->'sections') AS json
       FROM lessons WHERE html_file_id = ANY($1::varchar[]) AND published_at IS NOT NULL ORDER BY html_file_id, published_at DESC`, [ids]);
  for (const r of lessonRows) out.set(r.fileId, { lesson: r.json });
  const htmlIds = items.filter((i) => !out.has(i.id) && (i.contentType ?? "html") === "html").map((i) => i.id);
  if (htmlIds.length) for (const r of await q<{ id: string; content: string }>(`SELECT id, content FROM html_files WHERE id = ANY($1::varchar[])`, [htmlIds])) out.set(r.id, { html: r.content });
  return out;
};

async function readRows(q: Query, hasColumn: boolean): Promise<Map<string, Row>> {
  const rows = await q<Row>(
    `SELECT id, title, classroom, tracks, content_type${hasColumn ? ", subject_override" : ""} FROM html_files WHERE id = ANY($1::varchar[])`,
    [file.items.map((i) => i.htmlFileId)]);
  return new Map(rows.map((r) => [r.id, r]));
}

/** The card subject now (stored override, if any) and with the planned override — the server's own list computation. */
async function predict(q: Query, row: Row, planned: Item) {
  const base = { id: row.id, title: row.title, classroom: planned.classroom ?? row.classroom, contentType: row.content_type };
  const [now, next] = await withCurriculum(
    [{ ...base, classroom: row.classroom, subjectOverride: row.subject_override ?? null }, { ...base, subjectOverride: planned.subjectOverride }],
    contentLoader(q));
  return { now, next };
}

const show = (s: string | null) => `${s ?? "null"} („${subjectLabel(s)}”)`;
let failed = 0;
const hasColumnSql = `SELECT 1 FROM information_schema.columns WHERE table_name = 'html_files' AND column_name = 'subject_override'`;

if (!apply) {
  await withReadOnlyDb(async (q) => {
    const hasColumn = (await q(hasColumnSql)).length > 0;
    console.log(JSON.stringify({ mode: "dry", readOnly: true, decision: file.decision ?? null, migration0054Applied: hasColumn, items: file.items.length }));
    const rows = await readRows(q, hasColumn);
    for (const item of file.items) {
      const out: Record<string, unknown> = { htmlFileId: item.htmlFileId, planned: { subjectOverride: item.subjectOverride, classroom: item.classroom ?? null } };
      try {
        const row = rows.get(item.htmlFileId);
        if (!row) throw new Error("Az anyag nem található.");
        if (row.title !== item.title) throw new Error(`A cím eltér a jóváhagyottól: ${row.title}`);
        const gradeMove = item.classroom !== undefined && item.classroom !== row.classroom;
        if (gradeMove && row.tracks.length) throw new Error(`Csoportos anyag (${row.tracks.join(",")}); az évfolyamot az admin felületen kell rendezni.`);
        const { now, next } = await predict(q, row, item);
        const already = hasColumn && (row.subject_override ?? null) === item.subjectOverride && !gradeMove;
        Object.assign(out, {
          title: row.title,
          current: { classroom: row.classroom, subjectOverride: hasColumn ? row.subject_override ?? null : "n/a (no column yet)", cardSubject: show(now.subject), curriculum: now.curriculum?.label ?? null },
          predicted: { classroom: item.classroom ?? row.classroom, cardSubject: show(next.subject), curriculum: next.curriculum?.label ?? null },
          writes: already ? [] : [`setMaterialSubjectOverride(${item.subjectOverride ?? "null"})`, ...(gradeMove ? [`setMaterialClassroom(${row.classroom} -> ${item.classroom})`] : [])],
          status: already ? "already" : "dry-ok",
        });
        console.log(JSON.stringify(out));
      } catch (error) {
        failed++;
        console.log(JSON.stringify({ ...out, status: "error", error: error instanceof Error ? error.message.slice(0, 600) : String(error) }));
      }
    }
  });
  process.exit(failed ? 1 : 0);
}

// --apply: the admin write path itself (imported only here — the dry run never opens a writable pool).
const { dbPool } = await import("../../server/db");
const { setMaterialSubjectOverride } = await import("../../server/material-subject");
const { setMaterialClassroom } = await import("../../server/material-classroom");
const q: Query = async (sql, params) => (await dbPool.query(sql, params as unknown[] | undefined)).rows as never;
if (!(await q(hasColumnSql)).length) throw new Error("A 0054-es migráció még nem futott (html_files.subject_override hiányzik) — előbb merge + deploy.");
fs.mkdirSync(backupDir!, { recursive: true });
console.log(JSON.stringify({ mode: "apply", decision: file.decision ?? null, items: file.items.length }));
for (const item of file.items) {
  const out: Record<string, unknown> = { htmlFileId: item.htmlFileId, planned: { subjectOverride: item.subjectOverride, classroom: item.classroom ?? null } };
  try {
    const row = (await readRows(q, true)).get(item.htmlFileId);
    if (!row) throw new Error("Az anyag nem található.");
    if (row.title !== item.title) throw new Error(`A cím eltér a jóváhagyottól: ${row.title}`);
    const gradeMove = item.classroom !== undefined && item.classroom !== row.classroom;
    if (gradeMove && row.tracks.length) throw new Error(`Csoportos anyag (${row.tracks.join(",")}); az évfolyamot az admin felületen kell rendezni.`);
    if ((row.subject_override ?? null) === item.subjectOverride && !gradeMove) { console.log(JSON.stringify({ ...out, status: "already" })); continue; }
    const backupPath = path.join(backupDir!, `${item.htmlFileId}-subject-override.json`);
    if (!fs.existsSync(backupPath)) fs.writeFileSync(backupPath, JSON.stringify({ savedAt: new Date().toISOString(), decision: file.decision ?? null, row }));
    const change = await setMaterialSubjectOverride(item.htmlFileId, item.subjectOverride, null);
    const moved = gradeMove ? await setMaterialClassroom([item.htmlFileId], item.classroom!) : null;
    const after = (await readRows(q, true)).get(item.htmlFileId)!;
    if ((after.subject_override ?? null) !== item.subjectOverride || (item.classroom !== undefined && after.classroom !== item.classroom)) {
      throw new Error(`Visszaolvasás eltér: subject_override=${after.subject_override} classroom=${after.classroom}`);
    }
    const { now } = await predict(q, after, item);
    console.log(JSON.stringify({ ...out, status: "applied", change, moved, backup: backupPath, cardSubjectAfter: show(now.subject), classroomAfter: after.classroom }));
  } catch (error) {
    failed++;
    console.log(JSON.stringify({ ...out, status: "error", error: error instanceof Error ? error.message.slice(0, 600) : String(error) }));
  }
}
console.log(JSON.stringify({ note: "A futó szerver listája saját gyorsítótárból szolgál: a változás legfeljebb 5 percen belül (TTL) látszik az /api/html-files-ban." }));
await dbPool.end();
process.exit(failed ? 1 : 0);
