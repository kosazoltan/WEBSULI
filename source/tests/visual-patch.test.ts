import { test } from "node:test";
import assert from "node:assert/strict";
import { applyVisualPatch } from "../server/studio/visual-patch";
import type { Lesson } from "../shared/lesson-schema";
import type { SourceVisual } from "../shared/source-visuals";

/** Spec 2026-09-24 (docs/specs/2026-09-24-magyarazo-abrak.md, 3. szelet): az ábrakészítő csak foltot ad. */

const lesson = {
  title: "Az időszámítás", subject: "történelem", classroom: 5, mapId: "m1", sourceOnly: true, misconceptions: [],
  sections: [
    { heading: "A Hold", probaEnabled: true, blocks: [
      { kind: "explain", text: "A Hold változása alapján készült a holdnaptár.", depth: "core", readAloud: true, coversConceptIds: ["c1"] },
      { kind: "animate", animKind: "process", params: { steps: ["Hold változása → holdnaptár.", "Olimpia"] }, caption: "Kezdőpontok", coversConceptIds: ["c1"] },
    ] },
    { heading: "Évszázad", probaEnabled: true, blocks: [
      { kind: "explain", text: "100 év = 1 évszázad.", depth: "core", readAloud: true, coversConceptIds: ["c2"] },
    ] },
  ],
} as unknown as Lesson;

const moon = { animKind: "cycle", params: { center: "Föld", phases: [{ label: "Újhold", moon: 0 }, { label: "Első negyed", moon: 0.5, waxing: true }, { label: "Telihold", moon: 1 }, { label: "Utolsó negyed", moon: 0.5, waxing: false }] }, caption: "A Hold fázisai (holdnaptár)", coversConceptIds: ["c1"] };

test("a folt kicseréli a szövegdobozos ábrát holdciklusra, és beszúr; a tanítás bájtra azonos", () => {
  const result = applyVisualPatch(lesson, { sections: [
    { index: 0, visuals: [{ ...moon, replace: 1 }] },
    { index: 1, visuals: [{ after: 0, animKind: "timeline", params: { events: ["1–100: 1. évszázad", "101–200: 2. évszázad"] }, caption: "Évszázadok", coversConceptIds: ["c2"] }] },
  ] });
  assert.ok(result);
  assert.deepEqual([result.added, result.replaced, result.rejected], [1, 1, []]);
  assert.equal((result.lesson.sections[0].blocks[1] as { animKind: string }).animKind, "cycle");
  assert.equal((result.lesson.sections[1].blocks[1] as { animKind: string }).animKind, "timeline");
  assert.deepEqual(result.lesson.sections.map((s) => s.blocks.filter((b) => b.kind !== "animate")),
    lesson.sections.map((s) => s.blocks.filter((b) => b.kind !== "animate")));
  assert.equal(lesson.sections[0].blocks.length, 2, "az eredeti lecke nem módosult");
});

test("érvénytelen ábra kimarad okkal: hiányos params, idegen fogalom, nem ábra cseréje, kitalált fajta", () => {
  const result = applyVisualPatch(lesson, { sections: [{ index: 0, visuals: [
    { ...moon, params: { phases: [{ label: "Hold" }] } },
    { ...moon, coversConceptIds: ["c2"] },
    { ...moon, replace: 0 },
    { ...moon, animKind: "hologram" },
  ] }, { index: 9, visuals: [moon] }] });
  assert.ok(result);
  assert.equal(result.added + result.replaced, 0);
  assert.equal(result.rejected.length, 5);
  assert.match(result.rejected.join("\n"), /cycle\.phases/);
  assert.match(result.rejected.join("\n"), /nem tanított fogalom: c2/);
  assert.match(result.rejected.join("\n"), /nem ábra, nem cserélhető/);
  assert.match(result.rejected.join("\n"), /10\. fejezet: nincs ilyen fejezet/);
  assert.deepEqual(result.lesson.sections, lesson.sections);
});

test("nem folt (régi alakú teljes lecke) → null, a régi út méri; after = -1 a fejezet elejére", () => {
  assert.equal(applyVisualPatch(lesson, lesson), null);
  assert.equal(applyVisualPatch(lesson, { sections: [] }), null);
  const first = applyVisualPatch(lesson, { sections: [{ index: 1, visuals: [{ after: -1, animKind: "numberLine", params: { from: 0, to: 300, step: 100, marks: [{ value: 100, label: "1 évszázad" }] }, caption: "Évszázad a számegyenesen", coversConceptIds: ["c2"] }] }] });
  assert.equal(first?.lesson.sections[1].blocks[0].kind, "animate");
});

test("élő mérés 2026-09-24 (új lecke): a jelölt fogalmat meg nem nevező ábra okkal elutasítva — nem néma kiesés", () => {
  const concepts = [{ localId: "c1", term: "holdnaptár", examWeight: "core" as const }];
  const visual = (caption: string) => ({ sections: [{ index: 0, visuals: [{ ...moon, caption }] }] });
  const unnamed = applyVisualPatch(lesson, visual("A Hold fázisai egymás után a Föld körül."), concepts);
  assert.equal(unnamed?.added, 0);
  assert.match(unnamed!.rejected.join(" "), /egyik jelölt fogalmat sem nevezi meg szó szerint — írd bele: „holdnaptár”/);
  const named = applyVisualPatch(lesson, visual("A Hold fázisai: erre a körforgásra épült a holdnaptár."), concepts);
  assert.equal(named?.added, 1);
  assert.equal(applyVisualPatch(lesson, visual("A Hold fázisai egymás után a Föld körül."))?.added, 1, "fogalomlista nélkül nem ítél");
});

/* S3a-1b (docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md): forráshoz kötött ábra — a tétel szövege is korpusz, a
   fogalom-megnevezés szabálya nem fut, a nem létező azonosító lekerül, minden kiesés egy `dropped` sor okkal. */
const HONAPOK = { id: "v1", kind: "table", sourceFile: "naptar.pdf", page: 3, role: "Az iszlám naptár hónapjai.", conceptIds: [],
  data: { headers: ["Hónap", "Napok"], rows: [["Muharram", "30"], ["Szafar", "29"]] } } as SourceVisual;
const holdnaptar = [{ localId: "c1", term: "holdnaptár", examWeight: "core" as const }];
const sourceTable = (extra: Record<string, unknown> = {}) => ({ sections: [{ index: 0, visuals: [{ after: 0, animKind: "table",
  params: { headers: ["Hónap", "Napok"], rows: [["Muharram", "30"], ["Szafar", "29"]] }, caption: "Az iszlám hónapjai", coversConceptIds: ["c1"], ...extra }] }] });

test("S3a-1b E1: a forráshoz kötött tábla megmarad, pedig a cellái és a felirata nem nevezik meg a fogalmat", () => {
  const bound = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v1" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.ok(bound);
  assert.deepEqual([bound.added, bound.proposed, bound.dropped, bound.rejected], [1, 1, [], []]);
  assert.equal((bound.lesson.sections[0].blocks[1] as { sourceVisualId?: string }).sourceVisualId, "v1");
});

test("S3a-1b E1: ugyanez `sourceVisualId` nélkül kiesik, a `dropped` sora megnevezi a fejezetet, a fajtát és az okot", () => {
  const free = applyVisualPatch(lesson, sourceTable(), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.ok(free);
  assert.equal(free.added, 0);
  assert.equal(free.dropped.length, 1);
  assert.deepEqual([free.dropped[0].section, free.dropped[0].animKind, free.dropped[0].sourceVisualId], [0, "table", undefined]);
  assert.match(free.dropped[0].reason, /egyik jelölt fogalmat sem nevezi meg/);
  // A sémán bukó ábra is `dropped` sor (a nyers fajta / azonosító a válaszból, ha olvasható).
  const broken = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v1", params: { headers: [] } }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.deepEqual(broken!.dropped.map((d) => [d.section, d.animKind, d.sourceVisualId]), [[0, "table", "v1"]]);
  assert.ok(broken!.dropped[0].reason.length > 0);
});

test("S3a-1b E2: a leltárban nem szereplő `sourceVisualId` lekerül (jegyzettel); leltár nélkül megmarad", () => {
  const unknown = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v9", caption: "Az iszlám holdnaptár hónapjai" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.equal(unknown?.added, 1);
  assert.equal((unknown!.lesson.sections[0].blocks[1] as { sourceVisualId?: string }).sourceVisualId, undefined);
  assert.match(unknown!.notes.join(" "), /v9/);
  const noInventory = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v9", caption: "Az iszlám holdnaptár hónapjai" }), holdnaptar, { sourceVisualKinds: true });
  assert.equal((noInventory!.lesson.sections[0].blocks[1] as { sourceVisualId?: string }).sourceVisualId, "v9");
  // A nem létező azonosítójú ábra forráshoz nem kötöttként mérődik: a fogalom-megnevezés szabálya rá is fut.
  const unnamed = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v9" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.deepEqual([unnamed!.added, unnamed!.dropped[0]?.sourceVisualId], [0, undefined]);
});

test("S3a-1b E3: a forráshoz kötött illusztráció felirata a tétel szövegéből elfogadott; forrás nélkül kitalált felirat", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect x="10" y="10" width="100" height="80"/><text x="200" y="40" font-size="18" text-anchor="middle">Muharram</text></svg>';
  const patch = (extra: Record<string, unknown>) => ({ sections: [{ index: 0, visuals: [{ after: 0, animKind: "illustration", params: { svg }, caption: "Az első hónap", coversConceptIds: ["c1"], ...extra }] }] });
  const bound = applyVisualPatch(lesson, patch({ sourceVisualId: "v1" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.deepEqual([bound?.added, bound?.dropped], [1, []]);
  const free = applyVisualPatch(lesson, patch({}), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.equal(free?.added, 0);
  assert.match(free!.dropped[0].reason, /nem szereplő felirat: Muharram/);
});

/* Review #688 (S3a-1b): a tétel saját fogalmai, a felülírt csere, a leíró mezők a korpuszban, a kötött azonosítók, a javító folt szűrése. */
test("review #688: a tétel saját fogalmával nem átfedő ábra forráshoz nem kötöttként mérődik", () => {
  const other = { ...HONAPOK, conceptIds: ["c9"] } as SourceVisual;
  const unrelated = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v1" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [other] });
  assert.deepEqual([unrelated!.added, unrelated!.dropped[0]?.sourceVisualId, unrelated!.boundIds], [0, undefined, []]);
  assert.match(unrelated!.dropped[0].reason, /egyik jelölt fogalmat sem nevezi meg/);
  const related = applyVisualPatch(lesson, sourceTable({ sourceVisualId: "v1" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [{ ...HONAPOK, conceptIds: ["c1"] } as SourceVisual] });
  assert.deepEqual([related!.added, related!.boundIds], [1, ["v1"]]);
  const free = applyVisualPatch(lesson, sourceTable({ caption: "Az iszlám holdnaptár hónapjai" }), holdnaptar, { sourceVisualKinds: true, sourceVisuals: [HONAPOK] });
  assert.deepEqual([free!.added, free!.boundIds], [1, []], "forrás nélkül elfogadott ábra nem kötött");
});

test("review #688: ugyanarra a blokkra két csere — az utolsó marad, a felülírt kiesésként látszik", () => {
  const result = applyVisualPatch(lesson, { sections: [{ index: 0, visuals: [{ ...moon, replace: 1 }, { ...moon, replace: 1 }] }] });
  assert.equal(result?.replaced, 1);
  assert.equal(result!.dropped.length, 1);
  assert.match(result!.dropped[0].reason, /egy későbbi ábra is cseréli/);
});

test("review #688: a forrásábra felirata a tétel leíró mezőjéből (kép tárgya) is jöhet", () => {
  const kaaba = { id: "v5", kind: "photo", sourceFile: "naptar.pdf", page: 4, role: "Szent hely.", conceptIds: [], data: { depicts: "A Kaaba épülete Mekkában" } } as SourceVisual;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect x="10" y="10" width="100" height="80"/><text x="200" y="40" font-size="18" text-anchor="middle">Kaaba</text></svg>';
  const patch = { sections: [{ index: 0, visuals: [{ after: 0, animKind: "illustration", params: { svg }, caption: "A szent hely", coversConceptIds: ["c1"], sourceVisualId: "v5" }] }] };
  const bound = applyVisualPatch(lesson, patch, holdnaptar, { sourceVisualKinds: true, sourceVisuals: [kaaba] });
  assert.deepEqual([bound?.added, bound?.dropped, bound?.boundIds], [1, [], ["v5"]]);
});

test("review #688: a javító foltból csak a kért azonosítójú ábrák maradnak, a többi kiesés okkal", async () => {
  const { onlyRequestedVisuals } = await import("../server/studio/visual-patch");
  const json = { sections: [{ index: 0, visuals: [{ animKind: "table", sourceVisualId: "v1" }, { animKind: "cycle" }, { animKind: "process", sourceVisualId: "v7" }] }] };
  const { json: only, ignored } = onlyRequestedVisuals(json, new Set(["v1"]));
  assert.deepEqual(only, { sections: [{ index: 0, visuals: [{ animKind: "table", sourceVisualId: "v1" }] }] });
  assert.deepEqual(ignored.map((d) => [d.section, d.animKind]), [[0, "cycle"], [0, "process"]]);
  assert.match(ignored[0].reason, /nem kért ábra/);
  assert.deepEqual(onlyRequestedVisuals({ nem: "folt" }, new Set(["v1"])), { json: { nem: "folt" }, ignored: [] });
});
