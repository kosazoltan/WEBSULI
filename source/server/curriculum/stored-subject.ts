import type { CatalogSubject } from "../../shared/catalog-taxonomy";
import { subjectKeyOf } from "../../shared/subject-key";

/**
 * KARTYA-TARGY-FORRAS (docs/specs/2026-12-06-kartya-targy-forras.md): the home-page card subject comes from the stored subject
 * of the card's latest published lesson; the title / content guess (`subjectOfMaterial`) is only the fallback.
 */

/** NAT 2020 grade bands: no separate biology / physics / chemistry / geography before grade 7. */
const PRIMARY_SCIENCE = new Set<CatalogSubject>(["termeszetismeret", "foldrajz", "biologia", "fizika", "kemia"]);
const MIDDLE_SCIENCE = new Set<CatalogSubject>(["biologia", "fizika", "kemia", "foldrajz", "kornyezetismeret"]);

/** Grades 1–4: environment studies; grades 5–6: integrated science (`termeszetismeret`); grade 0 and 7+: unchanged. */
export function natBandSubject(key: CatalogSubject | null, classroom: number): CatalogSubject | null {
  if (!key) return null;
  if (classroom >= 1 && classroom <= 4 && PRIMARY_SCIENCE.has(key)) return "kornyezetismeret";
  if (classroom >= 5 && classroom <= 6 && MIDDLE_SCIENCE.has(key)) return "termeszetismeret";
  return key;
}

/**
 * Cards whose stored lesson subject must NOT decide (the title guess stays). Measured 2026-12-06 (live read-only export,
 * D:/tmp/tantargy-adat/lista.md):
 * - owner decision pending (C-list) — today's group must not change until the owner decides;
 * - a production error in the stored subject that no system path can fix (the published lesson subject is not editable).
 */
export const STORED_SUBJECT_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  ["c6b4656c-c292-45ea-8471-39273802188b", "owner decision pending: Bolyai science contest prep (biology vs. integrated science)"],
  ["2b4e9607-a548-4612-8c71-329ae09367cd", "owner decision pending: multi-subject competence test prep"],
  ["430a770a-26dc-48f2-9b81-a68bed6656da", "owner decision pending: multi-subject competence test prep"],
  ["vkgBtZ7CbozDWwRVVQvGX", "owner decision pending: civics vs. ethics"],
  ["a417e7b0-1b73-46f3-b4b5-dea724881ad4", "owner decision pending: career guidance has no subject key"],
  ["a30eff97-6879-4f0c-a843-99dd1866c580", "owner decision pending: grade-5 content on a grade-7 card"],
  ["3d7ac7c5-1d72-4ef7-bc81-f932f692bb03", "stored subject 'környezetismeret' is wrong (folk tale); the published lesson subject cannot be fixed"],
]);

/** The card subject from the stored lesson subject, or null when the fallback (title guess) must decide. */
export function storedSubjectKey(file: { id: string; classroom: number }, stored: string | null | undefined): CatalogSubject | null {
  if (STORED_SUBJECT_EXCEPTIONS.has(file.id)) return null;
  return natBandSubject(subjectKeyOf(stored), file.classroom);
}
