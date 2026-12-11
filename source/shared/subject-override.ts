import { z } from "zod";
import { CATALOG_SUBJECTS } from "./catalog-taxonomy";
import { SUBJECT_LABELS } from "./subjects";

/**
 * ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): the stored admin override of a file card's subject
 * (`html_files.subject_override`). NULL = automatic (the computed subject); `egyeb` = explicitly the „Egyéb” group.
 */
export const SUBJECT_OVERRIDE_OTHER = "egyeb";

/** Catalog subjects that have a home-page group name — any other key would land in „Egyéb” anyway. */
export const SUBJECT_OVERRIDE_KEYS: readonly string[] = CATALOG_SUBJECTS.filter((k) => Boolean(SUBJECT_LABELS[k]));

const VALUES = new Set<string>([...SUBJECT_OVERRIDE_KEYS, SUBJECT_OVERRIDE_OTHER]);

/** A valid stored override value (key or `egyeb`); anything else (stale / unknown) counts as automatic. */
export function isSubjectOverride(value: unknown): value is string {
  return typeof value === "string" && VALUES.has(value);
}

/** Request body of `PUT /api/html-files/:id/subject`: a key, `egyeb`, or null (back to automatic). */
export const subjectOverrideBodySchema = z.object({
  subjectOverride: z.union([z.string().refine(isSubjectOverride, "Ismeretlen tantárgy"), z.null()]),
}).strict();
