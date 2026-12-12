import test from "node:test";
import assert from "node:assert/strict";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { evaluateOpenAnswer } from "../shared/lesson-experience-score";
import type { Lesson } from "../shared/lesson-schema";
import { forbiddenTextHits, releaseGate } from "../server/studio/gates/release-gate";
import { stripSourceAttributions } from "../server/studio/source-attribution";
import { buildPedagoguePrompt, TEACHING_CONTRACT } from "../server/studio/step-io";

/* STUDIO-KIADASI-KAPU-SZOVEG (docs/specs/2026-12-08-studio-kiadasi-kapu-szovegjavitas.md): the safe, meaning-preserving source
   attribution ("a forrás szerint …") is removed before the final gates; every other source reference still stops the release gate. */

// Measured (live DB, read-only, job 92988dd6, lesson.misconceptions[4].text) — curriculum text, no personal data.
const MEASURED = "Egy vár keletkezéséről szóló monda eredetmonda – a forrás szerint a települések, várak keletkezése a történeti mondák témája.";
const MEASURED_FIXED = "Egy vár keletkezéséről szóló monda eredetmonda – a települések, várak keletkezése a történeti mondák témája.";

function lessonWith(texts: string[]): Lesson {
  const lesson = fusionFixture();
  return { ...lesson, misconceptions: texts.map((text) => ({ conceptId: "area", text })) };
}

test("E1: the measured misconception loses only its source attribution and the release gate passes", () => {
  const lesson = lessonWith([MEASURED]);
  assert.deepEqual(forbiddenTextHits(lesson).map((h) => `${h.pattern} ${h.path} ${h.sample}`), [
    "source-file lesson.misconceptions[0].text monda eredetmonda – a forrás szerint a települések",
  ], "the fixture reproduces the measured finding");
  const out = stripSourceAttributions(lesson);
  assert.equal(out.lesson.misconceptions[0].text, MEASURED_FIXED);
  assert.deepEqual(out.fixed, ["lesson.misconceptions[0].text"]);
  assert.deepEqual(forbiddenTextHits(out.lesson), []);
  assert.equal(releaseGate({ lesson: out.lesson, visuals: [] }).ok, true);
  assert.equal(lesson.misconceptions[0].text, MEASURED, "the input lesson is not mutated");
});

test("E2: sentence-initial attribution is removed with capitalisation; an inserted one merges the commas", () => {
  const out = stripSourceAttributions(lessonWith([
    "A forrás szerint a monda valós elemekhez kapcsolódik.",
    "A monda, a forrás szerint, valós elemekhez kapcsolódik.",
    "A monda valós elemekhez kapcsolódik, a forrás szerint.",
    "A feltöltött anyag szerint: a mese kitalált történet. A PDF szerint a monda nem.",
    "A monda a forrás szerint valós elemekhez kapcsolódik.",
  ]));
  assert.deepEqual(out.lesson.misconceptions.map((m) => m.text), [
    "A monda valós elemekhez kapcsolódik.",
    "A monda valós elemekhez kapcsolódik.",
    "A monda valós elemekhez kapcsolódik.",
    "A mese kitalált történet. A monda nem.",
    "A monda valós elemekhez kapcsolódik.",
  ]);
  assert.deepEqual(forbiddenTextHits(out.lesson), []);
});

test("E3: a reference that is not a safe attribution stays unchanged and the release gate still stops", () => {
  const texts = ["A monda szerepel a feltöltött anyagban.", "Lásd a PDF 3. oldalát.", "A Duna forrása szerint is ez a helyes."];
  const lesson = lessonWith(texts);
  const out = stripSourceAttributions(lesson);
  assert.deepEqual(out.lesson.misconceptions.map((m) => m.text), texts);
  assert.deepEqual(out.fixed, []);
  const gate = releaseGate({ lesson: out.lesson, visuals: [] });
  assert.equal(gate.ok, false);
  assert.deepEqual(forbiddenTextHits(out.lesson).map((h) => h.path), ["lesson.misconceptions[0].text", "lesson.misconceptions[1].text"]);
});

test("E3: everyday sentences (no false positive) and a question about the source stay unchanged", () => {
  const texts = [
    "A forrásvíz tiszta, a patak forrása szerint nevezték el a falut.",
    "Petőfi szerint a haza mindenekelőtt.",
    "Ez a forrás szerintem hiteles, a forrás szerinti adatok pontosak.",
    "A forrásnál kezdődik a patak.",
    "Melyik állítás igaz a forrás szerint?",
  ];
  const out = stripSourceAttributions(lessonWith(texts));
  assert.deepEqual(out.lesson.misconceptions.map((m) => m.text), texts);
  assert.deepEqual(out.fixed, []);
  assert.deepEqual(forbiddenTextHits(out.lesson).map((h) => h.path), ["lesson.misconceptions[4].text"], "the question still stops the gate");
});

test("E3: machine keys are not rewritten", () => {
  const lesson = lessonWith([MEASURED]);
  const withId = { ...lesson, misconceptions: [{ conceptId: "a forrás szerint x", text: MEASURED }] };
  const out = stripSourceAttributions(withId);
  assert.equal(out.lesson.misconceptions[0].conceptId, "a forrás szerint x");
  assert.equal(out.lesson.misconceptions[0].text, MEASURED_FIXED);
});

test("E4: a bank task keeps its original text when its own sample would lose the full score", () => {
  const lesson = fusionFixture();
  const task = lesson.experience!.tasks[0];
  const scored = { ...task, required: [["a forrás szerint"], ...task.required], sample: `A forrás szerint ${task.sample.charAt(0).toLowerCase()}${task.sample.slice(1)}` };
  assert.equal(evaluateOpenAnswer(scored.sample, scored).state, "ok", "precondition: the original sample scores");
  const safe = { ...task, id: "t-safe", sample: `A forrás szerint ${task.sample.charAt(0).toLowerCase()}${task.sample.slice(1)}` };
  const input: Lesson = { ...lesson, experience: { ...lesson.experience!, tasks: [scored, safe, ...lesson.experience!.tasks.slice(1)] } };
  const out = stripSourceAttributions(input);
  assert.deepEqual(out.lesson.experience!.tasks[0], scored, "the rubric depends on the phrase — unchanged, the gate decides");
  assert.equal(out.lesson.experience!.tasks[1].sample, task.sample, "the sample still scores after removal");
  assert.deepEqual(out.fixed, ["lesson.experience.tasks[1].sample"]);
});

test("E6: quoted text keeps its attribution phrase; the unquoted part is still stripped", () => {
  const quoted = "Az idézet: „A forrás szerint a monda valós elemekhez kapcsolódik.”";
  const out = stripSourceAttributions(lessonWith([quoted, `${quoted} A monda, a forrás szerint, régi.`]));
  assert.equal(out.lesson.misconceptions[0].text, quoted);
  assert.equal(out.lesson.misconceptions[1].text, `${quoted} A monda régi.`);
  assert.deepEqual(out.fixed, ["lesson.misconceptions[1].text"]);
});

test("E7: a bank task whose question (not only the sample) carries the phrase stays unchanged", () => {
  const lesson = fusionFixture();
  const task = lesson.experience!.tasks[0];
  const changed = { ...task, prompt: "Mi igaz? A forrás szerint a monda régi." } as typeof task;
  const input: Lesson = { ...lesson, experience: { ...lesson.experience!, tasks: [changed, ...lesson.experience!.tasks.slice(1)] } };
  const out = stripSourceAttributions(input);
  assert.deepEqual(out.lesson.experience!.tasks[0], changed);
  assert.deepEqual(out.fixed, []);
});

test("E8: markdown markers after the attribution are kept, a conjunction keeps its comma, the prepared-audio glossary is untouched", () => {
  const out = stripSourceAttributions(lessonWith(["A forrás szerint **a monda** régi.", "Esik, a forrás szerint, de nem sokáig."]));
  assert.deepEqual(out.lesson.misconceptions.map((m) => m.text), ["**A monda** régi.", "Esik, de nem sokáig."]);
  const base = fusionFixture();
  const glossary = [{ word: "x", meaning: "a forrás szerint y", example: "z" }];
  const en = { ...base, experience: { ...base.experience!, language: "en-GB", glossary } } as unknown as Lesson;
  assert.deepEqual((stripSourceAttributions(en).lesson.experience as { glossary: unknown }).glossary, glossary);
});

test("E5: the planner forbids source references in misconceptions; the author contract describes the real behaviour", () => {
  const prompt = buildPedagoguePrompt({ title: "T", subject: "magyar irodalom", classroom: 5, concepts: [] });
  assert.match(prompt, /misconceptions[^\n]*nem hivatkozik a forrásra/u);
  assert.doesNotMatch(TEACHING_CONTRACT, /a bank ELŐTT törli vagy átíratja/u);
  assert.match(TEACHING_CONTRACT, /közzététel előtt törli/u);
});
