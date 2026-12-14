import assert from "node:assert/strict";
import test from "node:test";
import { fusionFixture } from "../shared/fixtures/lesson-fusion";
import { ttsAudioHash } from "../shared/tts-audio-key";
import { gradeGaps, inspectLesson } from "../scripts/measure/readiness-report";

test("readiness keeps empty grades and distinguishes lesson count from subject coverage", () => {
  const grades = gradeGaps(Array.from({ length: 20 }, () => ({ classroom: 3, subject: "angol" })));
  assert.equal(grades.length, 10);
  assert.equal(grades[0].missing, 0);
  assert.deepEqual(grades[0].missingSubjects, ["matematika", "magyar", "termeszet"]);
  assert.equal(grades[9].missing, 20);
  assert.ok(grades[9].missingSubjects.includes("tortenelem"));
});

test("readiness rejects invalid lessons without echoing their text", async () => {
  const bad = await inspectLesson({ title: "sensitive title" }, [], new Set(), new Set());
  assert.equal(bad.release, false);
  assert.equal(bad.valid, false);
  assert.doesNotMatch(JSON.stringify(bad), /sensitive title/);
});

test("readiness counts distinct audio keys across lessons, reports both banks, and rejects stale clips", async () => {
  const lesson = fusionFixture();
  const exp = lesson.experience!;
  exp.language = "en-GB";
  exp.glossary = [{ word: "tree", translation: "fa", partOfSpeech: "noun", example: "I see a tree.", exampleTranslation: "Látok egy fát." }];
  const needed = new Set<string>();
  const have = new Set([await ttsAudioHash("tree", "en-GB")]);
  const stale = { lessonId: "test", heading: lesson.sections[0].heading, sectionIndex: 0, status: "ready" as const, attempts: 1, sourceHash: "old", clip: {} };
  const report = await inspectLesson(lesson, [stale], have, needed);
  assert.ok(report.valid);
  assert.equal(report.practice?.quiz.total, exp.quiz.length);
  assert.equal(report.practice?.tasks.total, exp.tasks.length);
  assert.equal(report.clips.available, 0);
  assert.ok(report.clips.missing.includes(0));
  assert.equal(report.audio?.missing, 1);
  assert.equal(report.audio?.texts, 2);
  lesson.title = "TODO";
  const second = await inspectLesson(lesson, [], have, needed);
  assert.equal(second.release, false);
  assert.equal(needed.size, 2);
});
