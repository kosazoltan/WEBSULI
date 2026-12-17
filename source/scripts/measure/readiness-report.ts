import { lessonSchema } from "../../shared/lesson-schema";
import { clipForeignLang } from "../../shared/clip-lang";
import { finalPracticeReport, type PracticeBankReport } from "../../shared/practice-policy";
import { eligibleSections, servableClips, type ClipRow } from "../../server/lesson-clips";
import { forbiddenTextHits, releaseGate, releaseTtsCheck } from "../../server/studio/gates/release-gate";

export function gradeGaps(files: readonly { classroom: number; subject: string | null }[]) {
  return Array.from({ length: 10 }, (_, i) => {
    const grade = i + 3;
    const lessons = files.filter(f => f.classroom === grade);
    const subjects = new Set(lessons.map(f => f.subject));
    const target = {
      matematika: ["matematika"], magyar: ["magyar-nyelvtan", "magyar-irodalom"], angol: ["angol"],
      termeszet: ["kornyezetismeret", "termeszetismeret", "biologia", "fizika", "kemia", "foldrajz"],
      ...(grade >= 5 ? { tortenelem: ["tortenelem"] } : {}),
    };
    return { grade, count: lessons.length, missing: Math.max(0, 20 - lessons.length),
      missingSubjects: Object.entries(target).filter(([, keys]) => !keys.some(key => subjects.has(key))).map(([name]) => name) };
  });
}

function bank(b: PracticeBankReport) {
  const applied = b.counts.alkalmazas;
  return { total: b.total, applied, limited: b.limited, shortfall: Math.max(0, b.lower - applied), status: b.status };
}

/** Contains no source passages, prompts, quiz answers, titles or user records. */
export async function inspectLesson(json: unknown, rows: ClipRow[], available: ReadonlySet<string>, needed: Set<string>) {
  const parsed = lessonSchema.safeParse(json);
  if (!parsed.success) return { valid: false as const, release: false, fields: parsed.error.issues.map(i => i.path.join(".")) };
  const lesson = parsed.data;
  const practice = finalPracticeReport(lesson.experience);
  const clips = servableClips(lesson, rows);
  const eligible = eligibleSections(lesson);
  const ready = new Set(clips.map(c => c.sectionIndex));
  const missing = eligible.filter(e => !ready.has(e.sectionIndex)).map(e => e.sectionIndex);
  const languages = new Set<string>();
  for (const { clip } of clips) {
    if ("steps" in clip) for (const step of clip.steps) for (const span of step.langSpans ?? []) languages.add(span.lang);
  }
  const audio = await releaseTtsCheck(lesson, async ids => {
    for (const id of ids) needed.add(id);
    return new Set(ids.filter(id => available.has(id)));
  });
  return {
    valid: true as const, release: releaseGate({ lesson, visuals: [] }).ok,
    hits: forbiddenTextHits(json).map(({ path, pattern }) => ({ path, pattern })),
    practice: practice && { quiz: bank(practice.report.quiz), tasks: bank(practice.report.tasks),
      low: practice.notes.some(n => n.reason === "practice_low"), meta: practice.metaProblems.length },
    clips: { expected: eligible.length, available: ready.size, missing,
      target: clipForeignLang(lesson.subject)?.code ?? null, marked: [...languages].sort() },
    language: lesson.experience?.language ?? null, glossary: lesson.experience?.glossary?.length ?? 0,
    audio: audio?.metrics ?? null,
  };
}
