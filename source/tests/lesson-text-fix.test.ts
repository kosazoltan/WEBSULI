/** Lecke-szövegjavítás (docs/specs/2026-12-27-lecke-szovegjavitas.md) X1, X2: a terv csak pontos egyezésnél ír, és csak a megadott helyeken. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { z } from "zod";
import { lessonTextFixSchema, planLessonTextFix, type LessonTextFix } from "../server/studio/lesson-text-fix";
import { compactFusionFixture, fusionFixture } from "../shared/fixtures/lesson-fusion";

const lesson = fusionFixture(), e = lesson.experience!;
const fix = (over: Partial<LessonTextFix> = {}): LessonTextFix => ({
  lessonId: "l1", title: lesson.title, keepClips: [], removeQuiz: [],
  changes: [
    { at: "title", from: lesson.title, to: "Háromszögek" },
    { at: "sections[0].heading", from: lesson.sections[0]!.heading, to: "Új fejezetcím" },
    { at: `quiz#${e.quiz[5]!.id}.options[1]`, from: e.quiz[5]!.options[1]!, to: "Új válasz" },
    { at: `tasks#${e.tasks[3]!.id}.required`, from: e.tasks[3]!.required, to: [["új"], ["szó", "szavak"]] },
  ], ...over,
});

describe("lecke-szövegjavítás", () => {
  it("X1: csak a felsorolt helyek változnak, a kérdést azonosító szerint találja meg; másodszorra nincs teendő", () => {
    const next = planLessonTextFix(lesson, fix())!;
    const expected = structuredClone(lesson);
    expected.title = "Háromszögek"; expected.sections[0]!.heading = "Új fejezetcím";
    expected.experience!.quiz[5]!.options[1] = "Új válasz"; expected.experience!.tasks[3]!.required = [["új"], ["szó", "szavak"]];
    assert.deepEqual(next, expected);
    assert.equal(planLessonTextFix(next, fix()), null);
    assert.notEqual(lesson.title, "Háromszögek", "a bemenet érintetlen");
  });

  it("X1: a felsorolt kérdés törlődik, a többi marad", () => {
    const compact = compactFusionFixture(), quiz = compact.experience!.quiz, extra = { ...quiz[3]!, id: "q-extra", question: "Ráadás kérdés a háromszögről?" };
    quiz.splice(4, 0, extra);
    const only = { ...fix(), changes: [{ at: "title", from: compact.title, to: "Háromszögek" }], removeQuiz: [{ id: extra.id, question: extra.question }] };
    const next = planLessonTextFix(compact, only)!;
    assert.deepEqual(next.experience!.quiz.map((x) => x.id), quiz.filter((x) => x !== extra).map((x) => x.id));
    assert.equal(planLessonTextFix(next, only), null);
  });

  it("X2: eltérő szöveg, eltérő kérdés, nem létező hely vagy félig javított lecke → hiba", () => {
    const [first, ...rest] = fix().changes;
    assert.throws(() => planLessonTextFix(lesson, fix({ changes: [{ ...first!, from: "más" }, ...rest] })), /eltér a listától.*title/);
    assert.throws(() => planLessonTextFix(lesson, fix({ removeQuiz: [{ id: e.quiz[2]!.id, question: "más" }] })), /törlendő kérdés eltér/);
    for (const at of ["sections[9].heading", "quiz#nincs.question", "sections[0].nincs", "tasks#x"]) assert.throws(() => planLessonTextFix(lesson, fix({ changes: [{ at, from: "a", to: "b" }] })), /nincs ilyen hely/);
    assert.throws(() => planLessonTextFix({ ...lesson, title: "Háromszögek" }, fix()), /eltér a listától/);
    assert.throws(() => planLessonTextFix(lesson, fix({ removeQuiz: [{ id: e.quiz[2]!.id, question: e.quiz[2]!.question }] })), /a javított lecke hibás: experience/);
  });

  it("X3: a jóváhagyott lista öt leckét javít, minden tétele valódi változás, a mintaválaszokban nincs gépies sablon", () => {
    const list = z.array(lessonTextFixSchema).parse(JSON.parse(readFileSync(new URL("../scripts/content-fix/fixes/ingyenes-leckek-2026-12-27.json", import.meta.url), "utf8")));
    assert.deepEqual(list.map((f) => f.lessonId.slice(0, 8)).length, 5);
    assert.equal(new Set(list.map((f) => f.lessonId)).size, 5);
    for (const f of list) {
      assert.equal(new Set(f.changes.map((c) => c.at)).size, f.changes.length, f.title);
      for (const c of f.changes) { assert.notDeepEqual(c.from, c.to, c.at); if (c.at.endsWith(".sample")) assert.doesNotMatch(String(c.to), /példáj/); }
    }
  });
});
