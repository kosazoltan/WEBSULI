import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lessonBudgetText, lessonVisibleText, measureLesson, runSourceVisualIds, words } from "../server/studio/lesson-metrics";
import { visualsOfSourceFiles } from "../shared/source-visuals";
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

/* PR #805 review: the measurement harness must report the same budgetWords as the engine — the engine counts the length budget
   with the run's map inventory ids (`visualsOn ? map.meta.visuals : []`, map.meta.visuals = visualsOfSourceFiles(source_files)). */
const storedVisual = (id: string) => ({ id, kind: "table", sourceFile: "lap.pdf", page: 1, role: "Forrás táblázata", data: { headers: ["egy", "kettő"], rows: [["a", "b"]] } });
const SOURCE_FILES = [{ name: "lap.pdf", kind: "pdf", visuals: [storedVisual("v1"), storedVisual("v2")] }, { name: "regi.txt", kind: "text" }];
const engineBudgetWords = (lesson: Pick<Lesson, "sections">, visualsOn: boolean) =>
  words(lessonBudgetText(lesson, new Set(visualsOn ? visualsOfSourceFiles(SOURCE_FILES).map((v) => v.id) : []))).length;

test("E5: runSourceVisualIds — source visuals ON: the run's map inventory ids, budgetWords equals the engine's count", () => {
  const lesson = lessonWith([{ kind: "animate", animKind: "table", params: tableParams(), caption: "Forrásábra", sourceVisualId: "v1" }]);
  const ids = runSourceVisualIds(true, SOURCE_FILES);
  assert.deepEqual(ids, ["v1", "v2"]);
  const m = measureLesson(lesson, { sourceText: "forrás", concepts: [], sourceVisualIds: ids });
  assert.equal(m.budgetWords, engineBudgetWords(lesson, true));
  assert.ok(m.visibleWords - m.budgetWords >= 300, `the source-bound table is outside the budget (${m.visibleWords} − ${m.budgetWords})`);
});

test("E6: runSourceVisualIds — source visuals OFF: empty list, budgetWords equals visibleWords (engine ignores the stored inventory)", () => {
  const lesson = lessonWith([{ kind: "animate", animKind: "table", params: tableParams(), caption: "Forrásábra", sourceVisualId: "v1" }]);
  assert.deepEqual(runSourceVisualIds(false, SOURCE_FILES), []);
  assert.deepEqual(runSourceVisualIds(true, null), [], "a map without stored files has no inventory");
  const m = measureLesson(lesson, { sourceText: "forrás", concepts: [], sourceVisualIds: runSourceVisualIds(false, SOURCE_FILES) });
  assert.equal(m.budgetWords, engineBudgetWords(lesson, false));
  assert.equal(m.budgetWords, m.visibleWords);
});

test("E7: the single-run measurement harness passes the run's inventory ids (feature flag aware) to measureLesson", () => {
  const harness = readFileSync(new URL("../scripts/measure/single-run-measure.mts", import.meta.url), "utf8");
  const calls = harness.match(/measureLesson\(lesson,[^\n]*/g) ?? [];
  assert.equal(calls.length, 1, "exactly one measureLesson call in the harness");
  assert.match(calls[0], /sourceVisualIds:\s*runSourceVisualIds\(measureSourceVisuals,\s*map\.source_files\)/);
  assert.match(harness, /SELECT source_text, source_files FROM knowledge_maps WHERE id=\$1/, "the run map's stored files are read");
});
