import assert from "node:assert/strict";
import test from "node:test";

import { ensureSectionVisuals, clipAtWord } from "../server/studio/section-visuals";
import { lessonSchema, type Lesson } from "../shared/lesson-schema";

/* Spec 2026-09-19 — a chapter without a figure gets its worked example as a process visual. */

const base: Lesson = lessonSchema.parse({
  title: "Műveleti sorrend", subject: "Matematika", classroom: 5, mapId: "m1", sourceOnly: true, misconceptions: [],
  sections: [
    { heading: "Szorzás előbb", probaEnabled: true, blocks: [
      { kind: "explain", text: "A szorzás és az osztás erősebb az összeadásnál és a kivonásnál.", depth: "core", readAloud: false, coversConceptIds: ["sorrend"] },
      { kind: "example", problem: "8 + 4 · 9 − 15 : 3", steps: ["4 · 9 = 36 és 15 : 3 = 5", "8 + 36 = 44", "44 − 5 = 39"], answer: "39", coversConceptIds: ["sorrend"] },
      { kind: "recap", bullets: ["Előbb szorzás és osztás."] },
    ] },
    { heading: "Már van ábra", probaEnabled: true, blocks: [
      { kind: "explain", text: "A zárójel mindent felülír, belülről kifelé haladunk.", depth: "core", readAloud: false, coversConceptIds: ["zarojel"] },
      { kind: "animate", animKind: "process", params: { steps: ["Belső zárójel", "Külső zárójel"] }, caption: "Zárójelek belülről kifelé.", coversConceptIds: ["zarojel"] },
      { kind: "recap", bullets: ["Zárójel először."] },
    ] },
    { heading: "Nincs levezetett példa", probaEnabled: true, blocks: [
      { kind: "explain", text: "Azonos rangú műveleteknél balról jobbra haladunk.", depth: "core", readAloud: false, coversConceptIds: ["balrol"] },
      { kind: "recap", bullets: ["Balról jobbra."] },
    ] },
  ],
});

test("példa-lépésekből process ábra kerül a figura nélküli fejezetbe, a többi fejezet érintetlen", () => {
  const { lesson, added } = ensureSectionVisuals(base);
  assert.deepEqual(added, [0]);
  const blocks = lesson.sections[0].blocks;
  assert.equal(blocks.length, 4);
  const visual = blocks[2];
  assert.equal(visual.kind, "animate");
  if (visual.kind !== "animate") return;
  assert.equal(visual.animKind, "process");
  assert.deepEqual(visual.params, { steps: ["4 · 9 = 36 és 15 : 3 = 5", "8 + 36 = 44", "44 − 5 = 39"] });
  assert.match(visual.caption, /8 \+ 4 · 9/);
  assert.deepEqual(visual.coversConceptIds, ["sorrend"]);
  assert.ok(lessonSchema.safeParse(lesson).success, "a bővített lecke sémahelyes");
  assert.deepEqual(lesson.sections[1], base.sections[1], "meglévő ábra mellé nem kerül új");
  assert.deepEqual(lesson.sections[2], base.sections[2], "példa nélkül nincs kitalált ábra");
});

test("a képaláírás a példa fogalmait a térkép szavaival nevezi meg (a címke-őr ezt méri)", () => {
  const { lesson } = ensureSectionVisuals(base, [{ localId: "sorrend", term: "műveleti sorrend" }, { localId: "zarojel", term: "zárójel" }]);
  const visual = lesson.sections[0].blocks[2];
  assert.equal(visual.kind, "animate");
  if (visual.kind !== "animate") return;
  assert.match(visual.caption, /\(műveleti sorrend\): 8 \+ 4 · 9/);
  const { lesson: noTerms } = ensureSectionVisuals(base, [{ localId: "sorrend" }]);
  const plain = noTerms.sections[0].blocks[2];
  assert.ok(plain.kind === "animate" && !/\(\)/.test(plain.caption), "term nélkül nincs üres zárójel");
});

test("mérve run 7 (job 1d5ee08b): a képaláírás hosszú feladatszöveget csak szóhatáron vág, számot nem csonkol", () => {
  assert.equal(clipAtWord("rövid", 120), "rövid");
  const long = "Számítsd ki lépésről lépésre, és írd le a megoldás menetét részletesen, minden műveletet külön sorban: 9 + 3 · 2 = 15, a hibás út 12 · 2 = 24";
  const clipped = clipAtWord(long, 120);
  assert.ok(clipped.length <= 120, `${clipped.length}`);
  assert.ok(clipped.endsWith("…"));
  assert.doesNotMatch(clipped, /\d…$/, "nem vág szám közepén");
  assert.ok(!clipped.includes("12 · 2 = 2") || clipped.includes("12 · 2 = 24"), "csonkolt egyenlőség tilos");
  const lesson = { ...base, sections: [{ ...base.sections[0], blocks: base.sections[0].blocks.map((b) => (b.kind === "example" ? { ...b, problem: long } : b)) }] };
  const visual = ensureSectionVisuals(lesson).lesson.sections[0].blocks[2];
  assert.ok(visual.kind === "animate" && visual.caption.endsWith("…") && !/= 2$/.test(visual.caption));
});

test("ha minden fejezetben van ábra, ugyanaz az objektum jön vissza", () => {
  const withVisuals = { ...base, sections: [base.sections[1]] };
  const result = ensureSectionVisuals(withVisuals);
  assert.equal(result.lesson, withVisuals);
  assert.deepEqual(result.added, []);
});

/* S3a-1b E4 (docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md): a forráshoz kötött ábrát a címke-tisztító nem tünteti el, így a
   fejezet nem kap pótló `process` ábrát a forrás ábrája helyett. */
test("S3a-1b E4: forráshoz kötött ábra mellett nincs pótló process; opció nélkül a mai viselkedés", async () => {
  const { stripUngroundedAnimateLabels } = await import("../server/studio/grounding");
  const concepts = [{ localId: "sorrend", term: "műveleti sorrend", examWeight: "core" as const }];
  const first = base.sections[0];
  const table = { kind: "animate", animKind: "table", params: { headers: ["Jel", "Erő"], rows: [["·", "erős"], ["+", "gyenge"]] }, caption: "A forrás táblája", coversConceptIds: ["sorrend"], sourceVisualId: "v1" };
  const withTable = { ...base, sections: [{ ...first, blocks: [first.blocks[0], table, ...first.blocks.slice(1)] }, ...base.sections.slice(1)] } as unknown as Lesson;
  const kept = ensureSectionVisuals(stripUngroundedAnimateLabels(withTable, concepts, { sourceBoundIds: new Set(["v1"]) }).lesson, concepts);
  assert.ok(!kept.added.includes(0), "a forrásábrás fejezet nem kap pótló ábrát");
  const animates = kept.lesson.sections[0].blocks.filter((b) => b.kind === "animate") as Array<{ animKind: string; sourceVisualId?: string }>;
  assert.deepEqual(animates.map((b) => [b.animKind, b.sourceVisualId]), [["table", "v1"]]);
  // Mutáció / mai viselkedés: opció nélkül a meg nem nevezett címke lekerül, a blokk eltűnik, és a pótló process megjelenik.
  const legacy = ensureSectionVisuals(stripUngroundedAnimateLabels(withTable, concepts).lesson, concepts);
  assert.ok(legacy.added.includes(0));
  assert.deepEqual((legacy.lesson.sections[0].blocks.filter((b) => b.kind === "animate") as Array<{ animKind: string }>).map((b) => b.animKind), ["process"]);
});
