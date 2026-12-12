/**
 * STUDIO-KIADASI-KAPU-SZOVEG (docs/specs/2026-12-08-studio-kiadasi-kapu-szovegjavitas.md): the safe source attribution in the
 * pupil-facing text.
 *
 * Measured (job 92988dd6, 2026-12-04): the planner wrote „… – a forrás szerint a települések, várak keletkezése …” into a
 * misconception; the author copies the list unchanged, the reviewer does not flag it, and the release gate (`source-file`) has no
 * repair round — every resume stopped at the same place. The old step machine removed this phrase deterministically
 * (`source-reference.ts`, spec 2026-09-30 D4); the module was dropped with the old machine (S4b) and the single-run engine never
 * got the step back.
 *
 * Only the attribution adverbial is removed („a forrás szerint”, „a feltöltött anyag szerint”, „a PDF szerint”): without it the
 * clause keeps its subject and predicate, so the statement is unchanged. Any other source reference (e.g. „szerepel a feltöltött
 * anyagban”, „a PDF 3. oldala”) is left as it is — the release gate still stops on it. The walk covers exactly the strings the
 * release gate checks (machine keys skipped).
 */
import { evaluateOpenAnswer } from "../../shared/lesson-experience-score";
import type { Lesson } from "../../shared/lesson-schema";
import { hasPreparedAudio } from "../../shared/tts-audio-key";
import { MACHINE_KEYS, QUOTED } from "./gates/release-gate";

const SOURCE_NOUN = String.raw`(?:forrás|PDF|feltöltött (?:anyag|forrás|dokumentum|fájl|tananyag))`;
/** Inserted attribution: „X, a forrás szerint, Y” → „X, Y”; „X, a forrás szerint.” → „X.” */
const INSERTED = new RegExp(String.raw`,\s*a ${SOURCE_NOUN} szerint(?=\s*[,.;:!?)])`, "giu");
/** Comma-delimited parenthetical: „A monda, a forrás szerint, régi.” → „A monda régi.” (both commas go; a conjunction / relative word keeps the clause comma). */
const PAIRED = new RegExp(String.raw`,\s*a ${SOURCE_NOUN} szerint,(?!\s*(?:de|hogy|mert|ezért|hanem|mivel|ha|pedig|viszont|ahol|amikor|amely\p{L}*|ami\p{L}*|aki\p{L}*)(?!\p{L}))\s*`, "giu");
/** Leading attribution: „A forrás szerint X” / „– a forrás szerint X” / „a forrás szerint: X” → „X” (Markdown markers before X are kept). */
const LEADING = new RegExp(String.raw`(?<!\p{L})a ${SOURCE_NOUN} szerint[,:]?\s+((?:\*\*|__|\*|_)*)(\S)`, "giu");

/** Unquoted part only: `before` is the text preceding this part in the whole string (sentence-start detection). */
function stripPlain(part: string, before: string): string {
  return part.replace(PAIRED, " ").replace(INSERTED, "").replace(LEADING, (_match, marks: string, next: string, offset: number) => {
    const head = (before + part.slice(0, offset)).trimEnd();
    const sentenceStart = !head || /[.!?:]$/u.test(head) || head.endsWith("**");
    return marks + (sentenceStart ? next.toLocaleUpperCase("hu") : next);
  });
}

/** The text without the safe source attribution (unchanged when there is none). Quoted text (the release gate's QUOTED) is kept whole. */
export function stripAttributionText(text: string): string {
  let out = "";
  text.split(QUOTED).forEach((part, i) => {
    out += i % 2 === 1 ? part : stripPlain(part, out);
  });
  return out;
}

function walk(value: unknown, path: string, fixed: string[], keepGlossary = false): unknown {
  if (typeof value === "string") {
    const out = stripAttributionText(value);
    if (out !== value) fixed.push(path);
    return out;
  }
  if (Array.isArray(value)) return value.map((v, i) => walk(v, `${path}[${i}]`, fixed, keepGlossary));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = MACHINE_KEYS.has(k) || (keepGlossary && k === "glossary") ? v : walk(v, `${path}.${k}`, fixed, keepGlossary);
    return out;
  }
  return value;
}

/**
 * Removes the safe source attribution from every pupil-facing text (paths as the release gate reports them). A bank task keeps
 * its original text when its own sample would no longer get the full score afterwards (the rubric depends on the phrase).
 */
export function stripSourceAttributions<T extends Lesson>(lesson: T): { lesson: T; fixed: string[] } {
  const fixed: string[] = [];
  // Prepared-audio language: the glossary audio was made for the produced text — the glossary is not rewritten (as in scrubSourceReferences).
  const language = lesson.experience?.language;
  const keepGlossary = typeof language === "string" && hasPreparedAudio(language);
  const next = walk(lesson, "lesson", fixed, keepGlossary) as T;
  const before = lesson.experience?.tasks;
  const after = next.experience?.tasks;
  if (!before || !after || !next.experience) return { lesson: next, fixed };
  const kept = after.map((task, i) => {
    const prefix = `lesson.experience.tasks[${i}]`;
    if (!fixed.some((p) => p === prefix || p.startsWith(`${prefix}.`) || p.startsWith(`${prefix}[`))) return task;
    // Only the sample may change: a rewritten question / option would leave the answer key (required, wrong answers) unchanged.
    const sampleOnly = fixed.every((p) => (!p.startsWith(`${prefix}.`) && !p.startsWith(`${prefix}[`)) || p === `${prefix}.sample`);
    if (sampleOnly && evaluateOpenAnswer(task.sample, task).state === "ok") return task;
    for (let j = fixed.length - 1; j >= 0; j--) if (fixed[j].startsWith(`${prefix}.`) || fixed[j].startsWith(`${prefix}[`)) fixed.splice(j, 1);
    return before[i];
  });
  return { lesson: { ...next, experience: { ...next.experience, tasks: kept } } as T, fixed };
}
