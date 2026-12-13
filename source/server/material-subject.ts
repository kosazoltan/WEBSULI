/**
 * ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): the ONE write path of the stored card-subject override
 * (`html_files.subject_override`, `_by`, `_at`). The admin route (`PUT /api/html-files/:id/subject`) and the one-off apply script
 * (`scripts/content-fix/apply-subject-override.mts`) both call it. Only the override columns change — no content, no lesson.
 */
import { eq } from "drizzle-orm";
import { htmlFiles } from "../shared/schema";
import { isSubjectOverride } from "../shared/subject-override";
import { db } from "./db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type SubjectOverrideChange = { before: string | null; after: string | null };

export class SubjectOverrideError extends Error {}

/** Sets (key / `egyeb`) or clears (null = automatic) the override; null result = no such material. Row-locked read of the old value. */
export async function setMaterialSubjectOverrideTx(tx: Tx, id: string, value: string | null, userId: string | null): Promise<SubjectOverrideChange | null> {
  if (value !== null && !isSubjectOverride(value)) throw new SubjectOverrideError(`Ismeretlen tantárgy: ${String(value).slice(0, 40)}`);
  const [row] = await tx.select({ before: htmlFiles.subjectOverride }).from(htmlFiles).where(eq(htmlFiles.id, id)).for("update");
  if (!row) return null;
  await tx.update(htmlFiles)
    .set({ subjectOverride: value, subjectOverrideBy: userId, subjectOverrideAt: new Date() })
    .where(eq(htmlFiles.id, id));
  return { before: row.before ?? null, after: value };
}

export function setMaterialSubjectOverride(id: string, value: string | null, userId: string | null): Promise<SubjectOverrideChange | null> {
  return db.transaction((tx) => setMaterialSubjectOverrideTx(tx, id, value, userId));
}
