import test from "node:test";
import assert from "node:assert/strict";
import { lessonBudgetText, lessonVisibleText, measureLesson, words } from "../server/studio/lesson-metrics";
import type { Lesson } from "../shared/lesson-schema";

/* P-028 S3b-1 (docs/specs/2026-12-02-p028-s3b1-szokeret-forrasabra.md): a forráshoz kötött táblázat / szabálydoboz /
   összehasonlító kártya / képes kártya / döntési fa szövege nem számít a lecke szókeretébe; a látható szószám változatlan. */

const filler = (n: number, word = "adat") => Array.from({ length: n }, (_, i) => `${word}${i}`).join(" ");

/** 300 szavas forrástábla: 20 sor × 3 cella × 5 szó. */
const tableParams = () => ({
  headers: ["egy", "kettő", "három"],
  rows: Array.from({ length: 20 }, (_, r) => [0, 1, 2].map((c) => filler(5, `t${r}x${c}y`))),
});

function lessonWith(blocks: unknown[]): Pick<Lesson, "sections"> {
  return { sections: [{ heading: "Fejezet", blocks: [{ kind: "explain", text: filler(40, "szo") }, ...blocks] }] } as unknown as Pick<Lesson, "sections">;
}

const INVENTORY = new Set(["v1", "v2"]);

test("E1: a leltárhoz kötött öt forrásfajta szövege kimarad a keretből", () => {
  const kinds: Array<[string, Record<string, unknown>]> = [
    ["table", tableParams()],
    ["ruleBox", { tone: "rule", items: [filler(30, "sz")] }],
    ["compareCards", { cards: [{ title: "A", lines: [filler(20, "a")] }, { title: "B", lines: [filler(20, "b")] }] }],
    ["pictureCards", { cards: [{ label: filler(3, "kep"), svg: "<svg></svg>" }] }],
    ["decisionTree", { root: { text: filler(10, "gy"), branches: [{ label: "igen", node: { text: filler(5, "l") } }, { label: "nem", node: { text: filler(5, "m") } }] } }],
  ];
  for (const [animKind, params] of kinds) {
    const lesson = lessonWith([{ kind: "animate", animKind, params, caption: "Forrásábra", sourceVisualId: "v1" }]);
    const budget = words(lessonBudgetText(lesson, INVENTORY)).length;
    const visible = words(lessonVisibleText(lesson)).length;
    assert.equal(budget, words(lessonBudgetText(lessonWith([]), INVENTORY)).length, `${animKind}: a kötött blokk nem számít a keretbe`);
    assert.ok(visible > budget, `${animKind}: a látható szószám a blokkot is számolja (${visible} > ${budget})`);
  }
});

test("E3: kitalált azonosító, más fajta, nem animate blokk — a keretbe számít", () => {
  const cases = [
    { kind: "animate", animKind: "table", params: tableParams(), caption: "Kitalált", sourceVisualId: "nincs-ilyen" },
    { kind: "animate", animKind: "table", params: tableParams(), caption: "Saját táblázat" },
    { kind: "animate", animKind: "process", params: { steps: [filler(10, "p"), filler(10, "q")] }, caption: "Lépések", sourceVisualId: "v2" },
    { kind: "example", text: filler(30, "pelda"), sourceVisualId: "v2" },
  ];
  for (const block of cases) {
    const lesson = lessonWith([block]);
    assert.equal(words(lessonBudgetText(lesson, INVENTORY)).length, words(lessonVisibleText(lesson)).length, JSON.stringify(block).slice(0, 80));
  }
});

test("E4: üres leltár (KI kapcsoló) — a keret bájtra a látható szöveg", () => {
  const lesson = lessonWith([{ kind: "animate", animKind: "table", params: tableParams(), caption: "Forrásábra", sourceVisualId: "v1" }]);
  assert.equal(lessonBudgetText(lesson, new Set()), lessonVisibleText(lesson));
});

test("E2: measureLesson — visibleWords változatlan, budgetWords a leltár azonosítóival mért", () => {
  const lesson = lessonWith([{ kind: "animate", animKind: "table", params: tableParams(), caption: "Forrásábra", sourceVisualId: "v1" }]);
  const ctx = { sourceText: "forrás", concepts: [] };
  const off = measureLesson(lesson, ctx);
  assert.equal(off.visibleWords, words(lessonVisibleText(lesson)).length);
  assert.equal(off.budgetWords, off.visibleWords, "leltár nélkül a kettő egyezik");
  const on = measureLesson(lesson, { ...ctx, sourceVisualIds: ["v1"] });
  assert.equal(on.visibleWords, off.visibleWords);
  assert.ok(on.visibleWords - on.budgetWords >= 300, `a 300 szavas forrástábla kimarad (${on.visibleWords} − ${on.budgetWords})`);
});
