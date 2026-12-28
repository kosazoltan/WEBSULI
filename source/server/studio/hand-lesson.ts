/**
 * Kézzel írt lecke feltöltése (docs/specs/2026-12-28-tananyag-f19-kezi-lecke.md): modell nélkül, a Stúdió mentési és közzétételi útján.
 * Csak a parancssori eszköz hívja; `userId` nélkül csak ellenőriz.
 */
import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { canonicalJson } from "../lib/canonical-hash";
import { htmlFiles, kmConcepts, knowledgeMaps, lessons } from "../../shared/schema";
import { publicationBankProblems } from "../../shared/lesson-experience";
import { experienceProblems } from "../../shared/lesson-experience-validation";
import { conceptIdsOf, lessonSchema } from "../../shared/lesson-schema";
import { verifyLessonSkillBank } from "../../shared/lesson-skill-checks";
import { computeCoverage, type MapConcept } from "./coverage";
import { createDrizzlePipelineStore, type PipelineStore } from "./pipeline-store";

export const HAND_LESSON_ORIGIN = "kézzel írt lecke, saját vázlatból";
const conceptsSchema = z.array(z.object({ id: z.string().trim().min(1).max(64), term: z.string().trim().min(1).max(200), definition: z.string().trim().min(1).max(2000) }).strict()).min(1).max(80);
export class HandLessonError extends Error {}
const fail = (problems: readonly string[]): never => { throw new HandLessonError([...new Set(problems)].join("\n")); };

export async function publishHandLesson(rawLesson: unknown, rawConcepts: unknown, userId?: string, store?: Pick<PipelineStore, "upsertLesson" | "publishLesson">) {
  const parsed = lessonSchema.safeParse(rawLesson), listed = conceptsSchema.safeParse(rawConcepts);
  if (!parsed.success || !listed.success) return fail([...(parsed.error?.issues ?? []), ...(listed.error?.issues ?? [])].map((i) => `${i.path.join(".")}: ${i.message}`));
  const lesson = parsed.data, concepts = listed.data, e = lesson.experience;
  if (!e) return fail(["hiányzik a feladatbank (experience)"]);
  const ids = concepts.map((c) => c.id), taught = new Set(conceptIdsOf(lesson));
  const used = new Set([...taught, ...[...e.methods, ...e.tasks, ...e.quiz].flatMap((x) => x.coversConceptIds), ...lesson.misconceptions.map((m) => m.conceptId)]);
  const problems = [
    ...ids.filter((id, i) => ids.indexOf(id) !== i).map((id) => `${id}: ismétlődő fogalom`),
    ...ids.filter((id) => !taught.has(id)).map((id) => `${id}: a tanításban nem szerepel`),
    ...[...used].filter((id) => !ids.includes(id)).map((id) => `${id}: nincs a fogalmak listáján`),
    ...experienceProblems(lesson, e), ...verifyLessonSkillBank(e, lesson.subject, lesson.sections).problems, ...publicationBankProblems(e),
  ];
  if (problems.length) return fail(problems);

  const summary = { title: lesson.title, classroom: lesson.classroom, sections: lesson.sections.length, tasks: e.tasks.length, quiz: e.quiz.length };
  const inputHash = createHash("sha256").update(canonicalJson({ hand: lesson, concepts })).digest("hex");
  const [known] = await db.select({ id: knowledgeMaps.id }).from(knowledgeMaps).where(eq(knowledgeMaps.inputHash, inputHash));
  const [same] = await db.select({ id: htmlFiles.id }).from(htmlFiles).where(and(eq(htmlFiles.contentType, "lesson"), eq(htmlFiles.title, lesson.title), eq(htmlFiles.classroom, lesson.classroom)));
  if (known || same) return fail([`már van ilyen lecke: ${same?.id ?? known!.id}`]);
  if (!userId) return { status: "ellenőrizve" as const, ...summary };

  const writer = store ?? await createDrizzlePipelineStore();
  const mapId = await db.transaction(async (tx) => {
    const [map] = await tx.insert(knowledgeMaps).values({
      title: lesson.title, subject: lesson.subject, classroom: lesson.classroom, status: "approved", inputHash, createdBy: userId, approvedBy: userId, approvedAt: new Date(),
      sourceFiles: [{ name: HAND_LESSON_ORIGIN, kind: "text" }], sourceText: concepts.map((c) => `${c.term}: ${c.definition}`).join("\n"),
    }).returning({ id: knowledgeMaps.id });
    await tx.insert(kmConcepts).values(concepts.map((c, i) => ({
      mapId: map!.id, localId: c.id, term: c.term, definition: c.definition, quote: c.definition, sourceRef: { file: HAND_LESSON_ORIGIN },
      type: "fact", examWeight: "core", verbatimOk: true, reviewState: "kept", orderIndex: i,
    })));
    return map!.id;
  });
  try {
    const lessonId = await writer.upsertLesson(null, mapId, { ...lesson, mapId });
    const map: MapConcept[] = concepts.map((c) => ({ localId: c.id, term: c.term, definition: c.definition, examWeight: "core" }));
    const { htmlFileId } = await writer.publishLesson({ lessonId, mapId, title: lesson.title, classroom: lesson.classroom, coverage: computeCoverage(lesson, map), quizItems: [], silent: true });
    return { status: "feltöltve" as const, id: htmlFileId, lessonId, mapId, ...summary };
  } catch (error) {
    // Félbemaradt feltöltés: a közzététel egy tranzakció (anyag nem maradt), a térkép és a leckesor itt tűnik el.
    await db.transaction(async (tx) => {
      await tx.delete(lessons).where(eq(lessons.mapId, mapId));
      await tx.delete(knowledgeMaps).where(eq(knowledgeMaps.id, mapId));
    });
    throw error;
  }
}
