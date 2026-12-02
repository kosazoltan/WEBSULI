// docs/specs/2026-12-02-p7c-szovegcsere.md — applies owner-approved, deterministic lesson text fixes through the SAME server
// function as the admin "apply repair" button: pending improved_html_files record → applyStructuredImprovement (full backup in
// material_improvement_backups, version + 1, quiz export, schema/completeness gates, one transaction). No model call.
// Usage (source/): npx tsx scripts/content-fix/apply-text-fix.mts <fixes.json> <admin-user-id> --backup-dir <dir> [--dry] [--only <item>]
// Conditional + idempotent: a lesson whose current text is not the expected old text is NOT written; an already fixed lesson is skipped.
import fs from "node:fs";
import path from "node:path";
import { and, eq, ne } from "drizzle-orm";
import { db, dbPool } from "../../server/db";
import { storage } from "../../server/storage";
import { applyStructuredImprovement, assertRepairCandidate, materialHash, repairHash } from "../../server/studio/structured-improvement";
import { htmlFiles, kmConcepts, knowledgeMaps, lessons, users } from "../../shared/schema";
import { lessonSchema } from "../../shared/lesson-schema";
import type { MapConcept } from "../../server/studio/coverage";
import { applyTextFixes, buildTextFixRepair, parseTextFixFile, textFixMismatches, type TextFix } from "./text-fix";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i === -1 ? undefined : process.argv[i + 1]; };
const [fixesPath, userId] = process.argv.slice(2);
const backupDir = arg("backup-dir");
const dry = process.argv.includes("--dry");
const only = arg("only");
if (!fixesPath || !userId || !backupDir) throw new Error("usage: apply-text-fix.mts <fixes.json> <admin-user-id> --backup-dir <dir> [--dry] [--only <item>]");
const file = parseTextFixFile(JSON.parse(fs.readFileSync(fixesPath, "utf8")));
const [admin] = await db.select({ id: users.id, isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId));
if (!admin?.isAdmin) throw new Error("A megadott felhasználó nem admin.");
fs.mkdirSync(backupDir, { recursive: true });

/** Same source shape and order as applyStructuredImprovement / loadSource (the freshness hash must match). */
async function sourceOf(mapId: string) {
  const [map] = await db.select({ subject: knowledgeMaps.subject, classroom: knowledgeMaps.classroom }).from(knowledgeMaps).where(eq(knowledgeMaps.id, mapId));
  if (!map) throw new Error("A forrás nem található.");
  const concepts = await db.select().from(kmConcepts).where(and(eq(kmConcepts.mapId, mapId), ne(kmConcepts.reviewState, "rejected")));
  return { ...map, concepts: concepts.map(c => ({ id: c.id, localId: c.localId, term: c.term, definition: c.definition, quote: c.quote, examWeight: c.examWeight as MapConcept["examWeight"] })).sort((a, b) => a.localId.localeCompare(b.localId)) };
}

let failed = 0;
for (const entry of file.lessons) {
  if (only && entry.item !== only) continue;
  const out: Record<string, unknown> = { item: entry.item, htmlFileId: entry.htmlFileId };
  try {
    const fixes = entry.fixes as TextFix[];
    const [current] = await db.select().from(lessons).where(eq(lessons.htmlFileId, entry.htmlFileId));
    const [material] = await db.select().from(htmlFiles).where(eq(htmlFiles.id, entry.htmlFileId));
    if (!current || !material) throw new Error("A lecke vagy az anyag nem található.");
    if (entry.lessonId && current.id !== entry.lessonId) throw new Error(`Más lecke tartozik az anyaghoz: ${current.id}`);
    Object.assign(out, { lessonId: current.id, versionBefore: current.version });
    const planned = applyTextFixes(lessonSchema.parse(current.json), fixes);
    if (planned.status === "already") { console.log(JSON.stringify({ ...out, status: "already" })); continue; }
    const source = await sourceOf(current.mapId);
    // Gate before any write (the apply transaction repeats it under lock).
    assertRepairCandidate(lessonSchema.parse(current.json), planned.lesson, source);
    const repair = buildTextFixRepair({ current, candidate: planned.lesson, materialHash: materialHash(material), sourceHash: repairHash(source), note: `${entry.item}: ${entry.note ?? "lektor-tényhiba szövegcseréje"} — ${file.decision ?? ""}`.slice(0, 4000) });
    const backupPath = path.join(backupDir, `${entry.item}-v${current.version}.json`);
    if (!fs.existsSync(backupPath)) fs.writeFileSync(backupPath, JSON.stringify({ savedAt: new Date().toISOString(), lessonId: current.id, version: current.version, updatedAt: current.updatedAt, json: current.json }));
    if (dry) { console.log(JSON.stringify({ ...out, status: "dry-ok", fixes: fixes.length, backup: backupPath })); continue; }
    const rec = await storage.createImprovedHtmlFile({
      originalFileId: material.id, title: material.title, content: JSON.stringify(repair), description: material.description,
      classroom: material.classroom, contentType: "lesson", improvementPrompt: `Lektor-tényhiba szövegcseréje (determinisztikus, modellhívás nélkül) — ${entry.item}`,
      baselineHash: null, status: "pending", createdBy: userId,
    }, { staleAfterMs: 60 * 60 * 1000 });
    if (!rec) throw new Error("Ehhez az anyaghoz épp fut egy javítás.");
    const applied = await applyStructuredImprovement(rec.id, userId, `${entry.item} — tulajdonosi jóváhagyás 2026-12-02 (szövegcsere)`);
    const [after] = await db.select({ version: lessons.version, json: lessons.json, updatedAt: lessons.updatedAt }).from(lessons).where(eq(lessons.id, current.id));
    const mismatches = textFixMismatches(after?.json, fixes);
    if (!applied.success || mismatches.length) throw new Error(`Visszaolvasás eltér: ${mismatches.join(", ")}`);
    console.log(JSON.stringify({ ...out, status: "applied", improvedId: rec.id, backupId: applied.backupId, versionAfter: after.version, updatedAt: after.updatedAt }));
  } catch (error) {
    failed++;
    console.log(JSON.stringify({ ...out, status: "error", error: error instanceof Error ? error.message.slice(0, 600) : String(error) }));
  }
}
await dbPool.end();
process.exit(failed ? 1 : 0);
