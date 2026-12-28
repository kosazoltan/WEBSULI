/**
 * Koppintós lecke feltöltése (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md, 2. döntés): csak a parancssori eszköz hívja, tanári átnézés és
 * tulajdonosi igen után. `userId` nélkül csak ellenőriz.
 */
import { and, eq } from "drizzle-orm";
import { db } from "./db";
import { htmlFiles } from "../shared/schema";
import { isSubjectOverride } from "../shared/subject-override";
import { TAP_CONTENT_TYPE, tapLessonSchema } from "../shared/tap-lesson";

export class TapLessonError extends Error {}

export async function publishTapLesson(raw: unknown, userId?: string): Promise<{ status: "ellenőrizve" | "feltöltve"; id?: string; title: string; rounds: number; tasks: number }> {
  const parsed = tapLessonSchema.safeParse(raw);
  if (!parsed.success) throw new TapLessonError(parsed.error.issues.map((i) => [i.path.join("."), i.message].filter(Boolean).join(": ")).join("\n"));
  const lesson = parsed.data;
  if (!isSubjectOverride(lesson.subject)) throw new TapLessonError(`ismeretlen tantárgy: ${lesson.subject}`);
  const summary = { title: lesson.title, rounds: lesson.rounds.length, tasks: lesson.rounds.reduce((n, r) => n + r.tasks.length, 0) };
  return db.transaction(async (tx) => {
    const same = await tx.select({ id: htmlFiles.id }).from(htmlFiles).where(and(eq(htmlFiles.contentType, TAP_CONTENT_TYPE), eq(htmlFiles.title, lesson.title), eq(htmlFiles.classroom, lesson.classroom)));
    if (same.length) throw new TapLessonError(`már van ilyen című koppintós lecke: ${same[0]!.id}`);
    if (!userId) return { status: "ellenőrizve" as const, ...summary };
    const [row] = await tx.insert(htmlFiles).values({
      userId, title: lesson.title, description: lesson.description, classroom: lesson.classroom, contentType: TAP_CONTENT_TYPE, content: JSON.stringify(lesson),
      subjectOverride: lesson.subject, subjectOverrideBy: userId, subjectOverrideAt: new Date(),
    }).returning({ id: htmlFiles.id });
    return { status: "feltöltve" as const, id: row!.id, ...summary };
  });
}
