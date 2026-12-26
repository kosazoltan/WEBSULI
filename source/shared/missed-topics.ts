/**
 * Missed question topics (docs/specs/2026-12-06-szuloi-heti-kerdestema.md): per quiz round at most 3 missed questions are kept on the
 * learner's activity row as `{ topic, question }` — the lesson section heading and the first 80 characters of the question text.
 * Privacy: the child's picked answer (and the correct answer) is never part of this value; `sanitizeMissedTopics` drops every other
 * key before writing and after reading.
 */
export const MAX_MISSED_TOPICS = 3;
export const QUESTION_SNIPPET_CHARS = 80;

export type MissedTopic = { topic: string | null; question: string };
/** The parts of a lesson the topic lookup needs (structurally compatible with the parsed lesson JSON). */
export type MissedTopicLesson = {
  sections: ReadonlyArray<{ heading: string }>;
  experience?: { quiz: ReadonlyArray<{ question: string; sectionIndex: number }> } | null;
};
/** A graded round: only the missed questions' text is read — `picked` / `correct` are ignored on purpose. */
export type MissedTopicRound = { kind: "quiz"; wrong: ReadonlyArray<{ question: string }> } | { kind: "tasks" };

/**
 * Whitespace collapsed; longer than 80 characters → cut on the last word boundary within 80 (hard cut without one), trailing
 * separators (`,;:–-`) dropped, then "…".
 */
export function questionSnippet(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= QUESTION_SNIPPET_CHARS) return clean;
  const head = clean.slice(0, QUESTION_SNIPPET_CHARS);
  const boundary = clean[QUESTION_SNIPPET_CHARS] === " " ? QUESTION_SNIPPET_CHARS : head.lastIndexOf(" ");
  const body = (boundary > 0 ? head.slice(0, boundary) : head).trimEnd().replace(/[\s,;:–-]+$/, "");
  return `${body}…`;
}

/** The round's missed questions (in order) as topics: section heading + question snippet; unique per snippet; at most 3. */
export function missedQuizTopics(lesson: MissedTopicLesson, round: MissedTopicRound): MissedTopic[] {
  if (round.kind !== "quiz") return [];
  const quiz = lesson.experience?.quiz ?? [];
  const out: MissedTopic[] = [];
  for (const miss of round.wrong) {
    if (out.length >= MAX_MISSED_TOPICS) break;
    const question = questionSnippet(miss.question);
    if (!question || out.some(t => t.question === question)) continue;
    const item = quiz.find(q => q.question === miss.question);
    const heading = item ? lesson.sections[item.sectionIndex]?.heading : undefined;
    out.push({ topic: heading?.trim() ? questionSnippet(heading) : null, question });
  }
  return out;
}

/** Keeps only `{ topic, question }` strings (re-cut), at most 3; anything else is dropped. Nothing usable → null. */
export function sanitizeMissedTopics(value: unknown): MissedTopic[] | null {
  if (!Array.isArray(value)) return null;
  const out: MissedTopic[] = [];
  for (const raw of value) {
    if (out.length >= MAX_MISSED_TOPICS) break;
    if (!raw || typeof raw !== "object") continue;
    const { topic, question } = raw as { topic?: unknown; question?: unknown };
    const q = typeof question === "string" ? questionSnippet(question) : "";
    if (!q) continue;
    const t = typeof topic === "string" ? questionSnippet(topic) : "";
    out.push({ topic: t || null, question: q });
  }
  return out.length ? out : null;
}
