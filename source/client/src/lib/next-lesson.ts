/**
 * MOBIL-EREDMENY-UTJA (docs/specs/2026-12-06-mobil-eredmeny-utja.md): "Következő lecke" after a finished practice round — the next
 * material of the same grade AND subject in the home list's curriculum order. Pure module (unit-tested).
 */
import { curriculumSort, type CurriculumHint } from "@shared/curriculum-order";
import { subjectLabel } from "@shared/subjects";

export type NextLessonCandidate = {
  id: string; title?: string; contentType?: string; classroom?: number | null; subject?: string | null;
  createdAt?: string; curriculum?: CurriculumHint;
};

/** Without a next material the button goes to the lesson list (the home page keeps its own filter). */
export const LESSON_LIST_HREF = "/";

export function materialHref(file: { id: string; contentType?: string }): string {
  return file.contentType === "pdf" ? `/materials/pdf/${file.id}` : `/preview/${file.id}`;
}

export function pickNextLesson<T extends NextLessonCandidate>(files: readonly T[], currentId: string, today: number): T | null {
  const current = files.find(file => file.id === currentId);
  if (!current) return null;
  // Same grouping as the home page's "Tantárgyanként" view: unknown / missing subjects share the "Egyéb" group.
  const subject = subjectLabel(current.subject);
  const ordered = curriculumSort(files.filter(file => file.classroom === current.classroom && subjectLabel(file.subject) === subject), today);
  return ordered[ordered.findIndex(file => file.id === currentId) + 1] ?? null;
}
