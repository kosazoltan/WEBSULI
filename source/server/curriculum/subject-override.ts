import type { CurriculumMatch } from "./match";
import { isSubjectOverride, SUBJECT_OVERRIDE_OTHER } from "../../shared/subject-override";

/**
 * ADMIN-TARGY-FELULIRAS (docs/specs/2026-12-07-admin-targy-feluliras.md): the stored admin override is the LAST step of the card
 * subject — after the title / content guess (and the stored lesson subject). `egyeb` → no subject and no curriculum position;
 * a key → that subject, keeping the curriculum label only if it belongs to the same subject (or is seasonal); a missing or
 * unknown stored value → the computed result unchanged.
 */
export function applySubjectOverride(
  override: string | null | undefined,
  subject: string | null,
  match: CurriculumMatch | null,
): { subject: string | null; match: CurriculumMatch | null } {
  if (!isSubjectOverride(override)) return { subject, match };
  if (override === SUBJECT_OVERRIDE_OTHER) return { subject: null, match: null };
  const keep = match && (match.kind === "seasonal" || match.subject === override);
  return { subject: override, match: keep ? match : null };
}
