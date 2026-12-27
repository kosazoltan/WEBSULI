/**
 * Leckeszöveg célzott javítása modell nélkül (docs/specs/2026-12-27-lecke-szovegjavitas.md). A javításlista minden eleme megmondja, hol áll, mi
 * a mostani és mi az új szöveg; ha a tárolt lecke bármelyik helyen eltér, semmi nem íródik. Az írás a meglévő javítási úton megy
 * (`applyStructuredImprovement`): kapuk, teljes mentés, verziólépés, játékkérdések — egy tranzakcióban, visszaállíthatóan.
 */
import { z } from "zod";
import { lessonSchema, type Lesson } from "../../shared/lesson-schema";
import { canonicalJson } from "../lib/canonical-hash";

const value = z.union([z.string(), z.array(z.array(z.string()))]);
export const lessonTextFixSchema = z.object({
  lessonId: z.string().min(1), title: z.string().min(1),
  /** `title`, `sections[0].…`, illetve `quiz#<azonosító>.options[1]` (methods / tasks / quiz). */
  changes: z.array(z.object({ at: z.string().min(1), from: value, to: value }).strict()).min(1),
  /** Fejezetek (0-tól), amelyeknek a kész kisfilmje az új szöveggel is igaz; a többi módosult fejezeté magától eltűnik az újragyártásig. */
  keepClips: z.array(z.number().int().nonnegative()).default([]),
  removeQuiz: z.array(z.object({ id: z.string().min(1), question: z.string().min(1) }).strict()).default([]),
}).strict();
export type LessonTextFix = z.infer<typeof lessonTextFixSchema>;
export class LessonTextFixError extends Error {}

const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
type Node = Record<string | number, unknown>;

/** A hely szülője és kulcsa; nem létező hely → hiba. */
function locate(lesson: Lesson, at: string): { parent: Node; key: string | number } {
  const banked = /^(methods|tasks|quiz)#([\w-]+)\.(.+)$/.exec(at);
  let node: unknown = lesson, path = at;
  if (banked) {
    const items = (lesson.experience?.[banked[1] as "quiz"] ?? []) as Array<{ id: string }>;
    node = items.find((item) => item.id === banked[2]);
    path = banked[3]!;
  }
  const keys = [...path.matchAll(/([A-Za-z]+)|\[(\d+)\]/g)].map((m) => (m[2] === undefined ? m[1]! : Number(m[2])));
  const last = keys.pop();
  for (const key of keys) node = node && typeof node === "object" ? (node as Node)[key] : undefined;
  if (last === undefined || !node || typeof node !== "object" || !Object.hasOwn(node, last)) throw new LessonTextFixError(`nincs ilyen hely a leckében: ${at}`);
  return { parent: node as Node, key: last };
}

/** A javított lecke; `null`, ha a lecke már minden javítást tartalmaz. Részben javított vagy eltérő leckénél hiba. */
export function planLessonTextFix(stored: unknown, fix: LessonTextFix): Lesson | null {
  const lesson = lessonSchema.parse(structuredClone(stored));
  const quiz = lesson.experience?.quiz ?? [];
  const present = fix.removeQuiz.filter((r) => quiz.some((q) => q.id === r.id));
  const done = fix.changes.filter((c) => { const { parent, key } = locate(lesson, c.at); return same(parent[key], c.to); }).length;
  if (done === fix.changes.length && !present.length) return null;
  for (const change of fix.changes) {
    const { parent, key } = locate(lesson, change.at);
    if (!same(parent[key], change.from)) throw new LessonTextFixError(`${fix.title}: a tárolt szöveg eltér a listától, semmi nem íródott: ${change.at}`);
    parent[key] = structuredClone(change.to);
  }
  for (const r of fix.removeQuiz) {
    const i = quiz.findIndex((q) => q.id === r.id);
    if (i < 0 || quiz[i]!.question !== r.question) throw new LessonTextFixError(`${fix.title}: a törlendő kérdés eltér a listától: ${r.id}`);
    quiz.splice(i, 1);
  }
  const fixed = lessonSchema.safeParse(lesson);
  if (!fixed.success) throw new LessonTextFixError(`${fix.title}: a javított lecke hibás: ${fixed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  return fixed.data;
}

export type LessonTextFixResult = { lessonId: string; title: string; status: "ellenőrizve" | "alkalmazva" | "már javítva"; changes: number; clipsKept?: number; backupId?: string };

/** A megtartott kisfilmek lenyomata az új szövegé lesz; csak kész és a régi szöveghez készült filmé. Ismételhető. */
async function keepClipsOf(fix: LessonTextFix, before: Lesson, after: Lesson): Promise<number> {
  if (!fix.keepClips.length) return 0;
  const { db } = await import("../db");
  const { and, eq } = await import("drizzle-orm");
  const { lessonClips } = await import("../../shared/schema");
  const { eligibleSections } = await import("../lesson-clips");
  const old = eligibleSections(before), fresh = eligibleSections(after);
  let kept = 0;
  for (const index of fix.keepClips) {
    const from = old.find((s) => s.sectionIndex === index), to = fresh.find((s) => s.sectionIndex === index);
    if (!from || !to || from.heading !== to.heading) continue;
    kept += (await db.update(lessonClips).set({ sourceHash: to.hash }).where(and(
      eq(lessonClips.lessonId, fix.lessonId), eq(lessonClips.sectionIndex, index), eq(lessonClips.heading, from.heading), eq(lessonClips.sourceHash, from.hash), eq(lessonClips.status, "ready")))).rowCount ?? 0;
  }
  return kept;
}

/** Száraz futás (`userId` nélkül): a teljes kapu az élő forrással, írás nélkül. */
export async function runLessonTextFix(fix: LessonTextFix, userId?: string): Promise<LessonTextFixResult> {
  const { db } = await import("../db");
  const { eq } = await import("drizzle-orm");
  const { htmlFiles, improvedHtmlFiles, lessons } = await import("../../shared/schema");
  const { applyStructuredImprovement, assertRepairCandidate, loadRepairSource, materialHash, repairHash } = await import("./structured-improvement");
  const [row] = await db.select().from(lessons).where(eq(lessons.id, fix.lessonId));
  if (!row?.htmlFileId) throw new LessonTextFixError(`${fix.title}: a közzétett lecke nem található.`);
  const base = { lessonId: row.id, title: fix.title, changes: fix.changes.length + fix.removeQuiz.length };
  const candidate = planLessonTextFix(row.json, fix);
  if (!candidate) {
    if (!userId) return { ...base, status: "már javítva" };
    // Ha az előző futás a filmek előtt megszakadt, itt pótolódik; a régi szöveget a lista adja vissza.
    const after = lessonSchema.parse(row.json), before = planLessonTextFix(after, { ...fix, removeQuiz: [], changes: fix.changes.map(({ at, from, to }) => ({ at, from: to, to: from })) })!;
    return { ...base, status: "már javítva", clipsKept: await keepClipsOf(fix, before, after) };
  }
  const [material] = await db.select().from(htmlFiles).where(eq(htmlFiles.id, row.htmlFileId));
  if (!material) throw new LessonTextFixError(`${fix.title}: a tananyag adatai nem találhatók.`);
  const source = await loadRepairSource(row.mapId), original = lessonSchema.parse(row.json);
  assertRepairCandidate(original, candidate, source);
  if (!userId) return { ...base, status: "ellenőrizve" };
  const [improved] = await db.insert(improvedHtmlFiles).values({
    originalFileId: material.id, title: candidate.title, classroom: candidate.classroom, contentType: "lesson", improvementPrompt: "Jóváhagyott szövegjavítás (modell nélkül)", createdBy: userId, status: "pending",
    content: JSON.stringify({ kind: "lesson-repair-fusion-1", lessonId: row.id, baseVersion: row.version, baselineHash: repairHash(row.json), baselineMaterialHash: materialHash(material), sourceHash: repairHash(source), previousLesson: original, candidate }),
  }).returning();
  const applied = await applyStructuredImprovement(improved!.id, userId, `Jóváhagyott szövegjavítás: ${base.changes} hely`);
  return { ...base, status: "alkalmazva", clipsKept: await keepClipsOf(fix, original, candidate), backupId: applied.backupId };
}
