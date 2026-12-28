/** Koppintós lecke (docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md) K1, K2: a számok gépi ellenőrzése és a kör menete. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { percentOf } from "../server/lib/material-result";
import { tapLessonFixture } from "../shared/fixtures/tap-lesson";
import { evaluateTapExpression, falseEquations, parseTapLesson, tapLessonSchema, tapTaskProblems, type TapTask } from "../shared/tap-lesson";
import { answerTask, nextTask, parentSentence, resultText, shuffledOptions, startRound } from "../shared/tap-round";

const lesson = tapLessonFixture(), round = lesson.rounds[0]!, first = round.tasks[0]!;
const problems = (over: Partial<TapTask>) => tapTaskProblems({ ...structuredClone(first), ...over });
const picture = (...groups: number[]) => ({ item: "alma" as const, box: "tanyer" as const, groups });

describe("K1: hibás lecke nem jut át", () => {
  it("kifejezések és egyenlőségláncok", () => {
    assert.deepEqual(["3 · 5", "20 : 5", "2 + 3 · 4", "10 − 2 − 3"].map(evaluateTapExpression), [15, 4, 14, 5]);
    for (const good of ["5 + 5 + 5 = 3 · 5 = 15", "6 · 10 = 60, ezért 6 · 5 = 30.", "20 : 5 = 4", "3 · 5 = ?", "5, 10, 15"]) assert.deepEqual(falseEquations(good), [], good);
    for (const bad of ["5 + 5 = 15", "3 · 5 = 15 = 5 + 5", "6 · 5 = 35.", "3 · = 15"]) assert.equal(falseEquations(bad).length, 1, bad);
  });
  it("a minta jó; a helyes gomb, a kép és a segítő kép eltérése kiderül", () => {
    assert.deepEqual(tapTaskProblems(first), []);
    assert.match(problems({ correct: 1 }).join(), /a helyes gomb 9, a kifejezés értéke 6/);
    assert.match(problems({ picture: picture(3, 4) }).join(), /a kép 7 darabot mutat, 6 kellene/);
    assert.match(problems({ hint: { ...first.hint, picture: picture(3, 3, 3) } }).join(), /a segítő kép 9 darabot mutat/);
    assert.match(problems({ hint: { ...first.hint, text: "2 · 3 = 8" } }).join(), /hamis egyenlőség: 2 · 3 = 8/);
    assert.match(problems({ expression: undefined }).join(), /számos válaszhoz kell a kifejezés/);
    assert.match(problems({ options: [first.options[0]!, first.options[0]!] }).join(), /két egyforma válasz/);
    assert.match(problems({ correct: 3, options: first.options.slice(0, 2) }).join(), /nincs ilyen sorszámú/);
  });
  it("képhez illő szorzás és összeadás; a csoportok száma is kérdezhető", () => {
    const fits = { expression: undefined, picture: picture(5, 5, 5), hint: { text: "Számold meg!", say: "Számold meg!" }, correct: 0 };
    assert.deepEqual(problems({ ...fits, options: [{ label: "3 · 5" }, { label: "3 · 4" }] }), []);
    assert.match(problems({ ...fits, options: [{ label: "5 · 3" }, { label: "3 · 4" }] }).join(), /a kép nem 5 · 3/);
    assert.match(problems({ ...fits, options: [{ label: "3 · 5" }, { label: "5 · 3" }] }).join(), /ugyanannyit érő/);
    assert.match(problems({ ...fits, options: [{ label: "5 + 5" }, { label: "5 + 3" }] }).join(), /a kép nem 5 \+ 5/);
    assert.deepEqual(problems({ ...fits, expression: "3", options: [{ label: "3" }, { label: "5" }] }), []);
    assert.match(problems({ ...fits, expression: "4", options: [{ label: "4" }, { label: "5" }] }).join(), /15 darabot mutat/);
  });
  it("a teljes lecke: ismétlődő azonosító, hamis bevezető, idegen mező, hibás JSON", () => {
    assert.ok(tapLessonSchema.safeParse(lesson).success);
    const broken = structuredClone(lesson);
    broken.rounds[1]!.tasks[0]!.id = first.id; broken.rounds[1]!.intro = "2 · 4 = 9";
    const text = JSON.stringify(tapLessonSchema.safeParse(broken).error?.issues);
    assert.match(text, /negyes\/harmas-2x3: ismétlődő feladatazonosító/); assert.match(text, /negyes: hamis egyenlőség: 2 · 4 = 9/);
    assert.equal(parseTapLesson(JSON.stringify(broken)), null);
    assert.equal(parseTapLesson("<html>"), null); assert.equal(parseTapLesson(""), null); assert.equal(parseTapLesson(undefined), null);
    assert.equal(parseTapLesson(JSON.stringify({ ...lesson, extra: 1 })), null);
    assert.equal(parseTapLesson(JSON.stringify(lesson))?.title, lesson.title);
  });
});

describe("K2: a kör menete és a szülői mondat", () => {
  it("elsőre jó; egy hiba után jó; két hiba után megmutatja; kétszer koppintás nem számít", () => {
    let s = answerTask(startRound(), first, 0);
    assert.deepEqual([s.phase, s.missed], ["jo", []]);
    assert.equal(answerTask(s, first, 1), s, "a kész feladaton a koppintás hatástalan");
    s = nextTask(s, round);
    const second = round.tasks[1]!;
    s = answerTask(s, second, 1);
    assert.deepEqual([s.index, s.phase, s.wrong], [1, "segit", [1]]);
    assert.equal(answerTask(s, second, 1), s, "ugyanaz a rossz gomb nem új hiba");
    assert.equal(nextTask(s, round), s, "válasz nélkül nincs továbblépés");
    s = nextTask(answerTask(s, second, 0), round);
    const third = round.tasks[2]!;
    s = answerTask(answerTask(s, third, 1), third, 2);
    assert.equal(s.phase, "mutat");
    assert.deepEqual(s.missed, [second.id, third.id]);
    for (let i = 2; i < round.tasks.length; i++) { s = nextTask(s, round); if (s.phase === "kerdes") s = answerTask(s, round.tasks[s.index]!, 0); }
    assert.equal(s.phase, "vege");
    assert.equal(parentSentence(round, s.missed), "„A 3-as tábla”: 8 feladatból 6 sikerült elsőre. Ezt érdemes még gyakorolni: 3 · 3 és 4 · 3.");
  });
  it("hibátlan kör; a levél első százaléka az összesített arány", () => {
    assert.equal(parentSentence(round, []), "„A 3-as tábla”: mind a 8 feladat elsőre sikerült.");
    const text = resultText(lesson.rounds, [{ roundId: "harmas", missed: [] }, { roundId: "negyes", missed: ["negyes-2x4", "negyes-3x4"] }, { roundId: "mar-nincs", missed: ["x"] }]);
    assert.equal(percentOf(text), 88);
    assert.match(text, /16 feladatból 14/); assert.match(text, /Kész körök: 2 a 2 közül/);
    assert.equal(percentOf(resultText(lesson.rounds, [])), 0);
  });
  it("a keverés minden választ megtart, és a jó válasz helye változik", () => {
    const places = new Set<number>();
    for (let i = 0; i < 200; i++) { const order = shuffledOptions(4); assert.deepEqual([...order].sort(), [0, 1, 2, 3]); places.add(order.indexOf(0)); }
    assert.equal(places.size, 4);
  });
});
