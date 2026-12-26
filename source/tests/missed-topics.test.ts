import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getTableConfig } from "drizzle-orm/pg-core";
import { gradeQuiz, gradePartialQuiz } from "../shared/lesson-result-email";
import { learnerActivity } from "../shared/schema";
import {
  MAX_MISSED_TOPICS, QUESTION_SNIPPET_CHARS, missedQuizTopics, questionSnippet, sanitizeMissedTopics, type MissedTopicLesson,
} from "../shared/missed-topics";

// docs/specs/2026-12-06-szuloi-heti-kerdestema.md — per quiz round at most 3 missed question topics, never the child's answer.

const CHILD_PICK = "GYEREK-VALASZA-XYZ";
const RIGHT = "HELYES-VALASZ-QWE";
const quizItem = (id: string, question: string, sectionIndex: number) =>
  ({ id, question, sectionIndex, options: [RIGHT, `${CHILD_PICK}-${id}`, "harmadik"], correctIndex: 0 });
const lesson: MissedTopicLesson & { experience: { quiz: ReturnType<typeof quizItem>[] } } = {
  sections: [{ heading: "Törtek összeadása" }, { heading: "Tizedes törtek" }, { heading: "Százalékszámítás" }],
  experience: {
    quiz: [
      quizItem("q1", "Mennyi 1/2 + 1/4?", 0),
      quizItem("q2", "Melyik a nagyobb: 0,5 vagy 0,45?", 1),
      quizItem("q3", "Mennyi 200 Ft 10 százaléka?", 2),
      quizItem("q4", "Mennyi 3/8 + 1/8?", 0),
      quizItem("q5", "Kerekítsd egész számra a 2,5-öt!", 1),
    ],
  },
};
const allWrong = { q1: 1, q2: 1, q3: 1, q4: 1, q5: 1 };

test("questionSnippet: short text unchanged, whitespace collapsed", () => {
  assert.equal(questionSnippet("  Mennyi   1/2 +\n 1/4?  "), "Mennyi 1/2 + 1/4?");
  const exact = "a".repeat(QUESTION_SNIPPET_CHARS);
  assert.equal(questionSnippet(exact), exact, "exactly 80 characters is kept whole");
});

test("questionSnippet: longer than 80 characters is cut on a word boundary with an ellipsis", () => {
  const long = "Egy vonat reggel nyolckor indul Budapestről Szegedre, átlagsebessége hetven kilométer óránként, mikor ér oda?";
  const cut = questionSnippet(long);
  assert.ok(cut.endsWith("…"), cut);
  const body = cut.slice(0, -1);
  assert.ok(body.length <= QUESTION_SNIPPET_CHARS, `${body.length}`);
  assert.ok(long.startsWith(body), "the snippet is a prefix of the question");
  assert.equal(long[body.length], " ", "the cut falls on a word boundary (next character is a space)");
  assert.equal(body, body.trimEnd(), "no trailing space before the ellipsis");
});

test("questionSnippet: a trailing comma / colon / dash before the ellipsis is dropped", () => {
  const q = "Mennyi 1/2 + 1/3? Hozd közös nevezőre a törteket, majd add össze a számlálókat, és ha lehet, egyszerűsítsd!";
  assert.equal(questionSnippet(q), "Mennyi 1/2 + 1/3? Hozd közös nevezőre a törteket, majd add össze a számlálókat…");
});

test("questionSnippet: a single word longer than 80 characters is hard-cut at 80", () => {
  const word = "x".repeat(120);
  assert.equal(questionSnippet(word), `${"x".repeat(QUESTION_SNIPPET_CHARS)}…`);
});

test("missedQuizTopics: at most 3 topics per quiz round, in the order of the missed questions, with the section heading", () => {
  const topics = missedQuizTopics(lesson, gradeQuiz(lesson.experience.quiz, allWrong));
  assert.equal(MAX_MISSED_TOPICS, 3);
  assert.equal(topics.length, 3);
  assert.deepEqual(topics, [
    { topic: "Törtek összeadása", question: "Mennyi 1/2 + 1/4?" },
    { topic: "Tizedes törtek", question: "Melyik a nagyobb: 0,5 vagy 0,45?" },
    { topic: "Százalékszámítás", question: "Mennyi 200 Ft 10 százaléka?" },
  ]);
});

test("missedQuizTopics: the child's answer and the correct answer are never part of the stored value", () => {
  const graded = gradeQuiz(lesson.experience.quiz, allWrong);
  assert.ok(JSON.stringify(graded).includes(CHILD_PICK), "precondition: the graded round does carry the child's pick");
  const stored = JSON.stringify(missedQuizTopics(lesson, graded));
  assert.ok(!stored.includes(CHILD_PICK), stored);
  assert.ok(!stored.includes(RIGHT), stored);
  for (const t of missedQuizTopics(lesson, graded)) assert.deepEqual(Object.keys(t).sort(), ["question", "topic"]);
});

test("missedQuizTopics: empty cases — all correct, skipped-only partial round with no wrong answer, tasks round", () => {
  assert.deepEqual(missedQuizTopics(lesson, gradeQuiz(lesson.experience.quiz, { q1: 0, q2: 0 })), []);
  const partial = gradePartialQuiz(lesson.experience.quiz, { q1: 0, q2: -1 });
  assert.ok(partial);
  assert.deepEqual(missedQuizTopics(lesson, partial), []);
  assert.deepEqual(missedQuizTopics(lesson, { kind: "tasks" }), []);
});

test("missedQuizTopics: a skipped question counts as missed; unknown section → topic null; question snippet is cut", () => {
  const longQ = "Egy vonat reggel nyolckor indul Budapestről Szegedre, átlagsebessége hetven kilométer óránként, mikor ér oda?";
  const odd = { sections: [{ heading: "Mozgás" }], experience: { quiz: [quizItem("a", longQ, 0), quizItem("b", "Mi a sebesség mértékegysége?", 7)] } };
  const topics = missedQuizTopics(odd, gradeQuiz(odd.experience.quiz, { a: -1, b: 2 }));
  assert.equal(topics.length, 2);
  assert.equal(topics[0].topic, "Mozgás");
  assert.equal(topics[0].question, questionSnippet(longQ));
  assert.deepEqual(topics[1], { topic: null, question: "Mi a sebesség mértékegysége?" });
});

test("missedQuizTopics: duplicate questions collapse to one topic", () => {
  const dup = { sections: [{ heading: "A" }], experience: { quiz: [quizItem("a", "Ugyanaz a kérdés?", 0), quizItem("b", "Ugyanaz a kérdés?", 0)] } };
  assert.equal(missedQuizTopics(dup, gradeQuiz(dup.experience.quiz, { a: 1, b: 1 })).length, 1);
});

test("sanitizeMissedTopics: keeps only topic + question, re-cuts, caps at 3, drops foreign keys; empty / invalid → null", () => {
  const long = "szó ".repeat(40);
  const out = sanitizeMissedTopics([
    { topic: "T1", question: long, picked: CHILD_PICK, correct: RIGHT },
    { topic: null, question: "Q2" },
    { topic: 5, question: "Q3" },
    { question: "" },
    { topic: "T4", question: "Q4" },
    { topic: "T5", question: "Q5" },
  ]);
  assert.ok(out);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map(t => Object.keys(t).sort()), [["question", "topic"], ["question", "topic"], ["question", "topic"]]);
  assert.ok(!JSON.stringify(out).includes(CHILD_PICK) && !JSON.stringify(out).includes(RIGHT));
  assert.equal(out[0].question, questionSnippet(long));
  assert.deepEqual(out[1], { topic: null, question: "Q2" });
  assert.deepEqual(out[2], { topic: null, question: "Q3" }, "a non-string topic becomes null");
  assert.equal(sanitizeMissedTopics([]), null);
  assert.equal(sanitizeMissedTopics(null), null);
  assert.equal(sanitizeMissedTopics("nem lista"), null);
});

const migration = readFileSync(new URL("../migrations/0053_learner_activity_missed_topics.sql", import.meta.url), "utf8");
test("migration 0053: additive, idempotent, nullable jsonb column — matches the Drizzle schema", () => {
  const sqlOnly = migration.split(/\r?\n/).filter(l => !l.trim().startsWith("--")).join("\n");
  assert.match(sqlOnly, /ALTER TABLE learner_activity ADD COLUMN IF NOT EXISTS missed_topics jsonb;/);
  assert.doesNotMatch(sqlOnly, /NOT NULL|DROP|DELETE|UPDATE/i);
  const col = getTableConfig(learnerActivity).columns.find(c => c.name === "missed_topics");
  assert.ok(col, "learnerActivity.missedTopics column");
  assert.equal(col.getSQLType(), "jsonb");
  assert.equal(col.notNull, false);
});

test("wiring: both quiz activity writers store the missed topics, the writer sanitizes", () => {
  const src = readFileSync(new URL("../server/lesson-result-email.ts", import.meta.url), "utf8");
  assert.equal((src.match(/missedTopics: missedQuizTopics\(/g) ?? []).length, 2, "sendLessonResultOnce + recordQuizActivity");
  const learnersSrc = readFileSync(new URL("../server/learners.ts", import.meta.url), "utf8");
  assert.match(learnersSrc, /missedTopics: sanitizeMissedTopics\(entry\.missedTopics\)/);
});
