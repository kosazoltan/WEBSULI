// docs/specs/2026-12-06-mobil-tantargy-adat.md — applies owner-approved grade (classroom) corrections through the SAME server
// function as the admin file editor (PATCH /api/html-files/:id → setMaterialClassroomTx): html_files.classroom + lessons.json
// .classroom (version + 1, lesson art) + knowledge_maps.classroom in one transaction, with the busy-guard and the shared-map
// guard. No model call, no hand-written SQL write.
// Usage (source/): npx tsx scripts/content-fix/apply-classroom-fix.mts <fixes.json> --backup-dir <dir> [--dry]
// fixes.json: { "decision": "...", "items": [{ "htmlFileId": "...", "from": 3, "to": 2, "title": "..." }] }
// Conditional + idempotent: an item whose current grade is neither `from` nor `to` is NOT written; an item already at `to` is skipped.
import fs from "node:fs";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { db, dbPool } from "../../server/db";
import { setMaterialClassroom } from "../../server/material-classroom";
import { htmlFiles, knowledgeMaps, lessons } from "../../shared/schema";

type Item = { htmlFileId: string; from: number; to: number; title?: string };
const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const fixesPath = process.argv[2];
const backupDir = arg("backup-dir");
const dry = process.argv.includes("--dry");
if (!fixesPath || !backupDir) throw new Error("usage: apply-classroom-fix.mts <fixes.json> --backup-dir <dir> [--dry]");
const file = JSON.parse(fs.readFileSync(fixesPath, "utf8")) as { decision?: string; items: Item[] };
if (!Array.isArray(file.items) || !file.items.length) throw new Error("A javítási fájl üres.");
fs.mkdirSync(backupDir, { recursive: true });

/** The grade as stored in every place the admin path writes (file, lesson JSON, source map). */
async function snapshot(id: string) {
  const [file] = await db.select({ id: htmlFiles.id, title: htmlFiles.title, classroom: htmlFiles.classroom, tracks: htmlFiles.tracks }).from(htmlFiles).where(eq(htmlFiles.id, id));
  const rows = await db.select({ id: lessons.id, mapId: lessons.mapId, version: lessons.version, json: lessons.json, updatedAt: lessons.updatedAt }).from(lessons).where(eq(lessons.htmlFileId, id));
  const maps = rows.length ? await db.select({ id: knowledgeMaps.id, classroom: knowledgeMaps.classroom }).from(knowledgeMaps).where(inArray(knowledgeMaps.id, rows.map((r) => r.mapId))) : [];
  return { file, lessons: rows, maps };
}
const lessonGrades = (s: Awaited<ReturnType<typeof snapshot>>) => s.lessons.map((l) => (l.json as { classroom?: unknown })?.classroom);

let failed = 0;
for (const item of file.items) {
  const out: Record<string, unknown> = { htmlFileId: item.htmlFileId, from: item.from, to: item.to };
  try {
    const before = await snapshot(item.htmlFileId);
    if (!before.file) throw new Error("Az anyag nem található.");
    Object.assign(out, { title: before.file.title, classroomBefore: before.file.classroom, lessonGradesBefore: lessonGrades(before), mapGradesBefore: before.maps.map((m) => m.classroom) });
    if (item.title && item.title !== before.file.title) throw new Error(`A cím eltér a jóváhagyottól: ${before.file.title}`);
    if (before.file.classroom === item.to && lessonGrades(before).every((g) => g === item.to)) { console.log(JSON.stringify({ ...out, status: "already" })); continue; }
    // Same guard as the admin PATCH route (#1986): a track member keeps the track's content grade — refuse instead of bypassing it.
    if (before.file.tracks.length) throw new Error(`Csoportos anyag (${before.file.tracks.join(",")}); az évfolyamot az admin felületen kell rendezni.`);
    if (before.file.classroom !== item.from) throw new Error(`A jelenlegi évfolyam ${before.file.classroom}, nem a várt ${item.from}.`);
    const backupPath = path.join(backupDir, `${item.htmlFileId}-classroom-${before.file.classroom}.json`);
    if (!fs.existsSync(backupPath)) fs.writeFileSync(backupPath, JSON.stringify({ savedAt: new Date().toISOString(), decision: file.decision ?? null, ...before }));
    out.backup = backupPath;
    if (dry) { console.log(JSON.stringify({ ...out, status: "dry-ok" })); continue; }
    const result = await setMaterialClassroom([item.htmlFileId], item.to);
    const after = await snapshot(item.htmlFileId);
    const ok = after.file?.classroom === item.to && lessonGrades(after).every((g) => g === item.to) && after.maps.every((m) => m.classroom === item.to);
    if (!ok) throw new Error(`Visszaolvasás eltér: file=${after.file?.classroom} lessons=${lessonGrades(after).join(",")} maps=${after.maps.map((m) => m.classroom).join(",")}`);
    console.log(JSON.stringify({ ...out, status: "applied", result, classroomAfter: after.file?.classroom, lessonVersionsAfter: after.lessons.map((l) => l.version) }));
  } catch (error) {
    failed++;
    console.log(JSON.stringify({ ...out, status: "error", error: error instanceof Error ? error.message.slice(0, 600) : String(error) }));
  }
}
await dbPool.end();
process.exit(failed ? 1 : 0);
