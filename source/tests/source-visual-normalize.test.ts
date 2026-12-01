import assert from "node:assert/strict";
import test from "node:test";

import { normalizeSourceVisualParams, normalizeTableData, splitSourceTable, SOURCE_TABLE_BLOCK_ROWS } from "../shared/source-visual-normalize";
import { dropUndrawableSourceVisuals, sourceVisualProblems, visualParamProblems } from "../shared/lesson-visual-params";
import { sanitizeSourceVisuals } from "../shared/source-visuals";

// Spec docs/specs/2026-12-01-tgm-s3a2a-forrasabra-normalizalas.md (TGM S3a-2a): determinisztikus normalizálás a séma előtt
// (vak J4, tt J5) — csak a normalizálhatatlan forrásábra esik ki.

const table = (extra: Record<string, unknown> = {}) => ({ caption: "Az igeidők", headers: ["", "jelen", "múlt"], rows: [["én", "írok", "írtam"], ["te", "írsz", "írtál"]], ...extra });
const animate = (animKind: string, params: unknown, sourceVisualId?: string) => ({ kind: "animate", animKind, params, caption: "", coversConceptIds: ["c1"], ...(sourceVisualId ? { sourceVisualId } : {}) });
const lessonOf = (...blocks: unknown[]) => ({ sections: [{ heading: "A", blocks: [{ kind: "explain", text: "x" }, ...blocks] }] });
const ok = (kind: string, params: unknown) => assert.deepEqual(visualParamProblems(kind, params), [], JSON.stringify(params));

test("N1 (J4): a normalizálható apróságok — esetenként a séma előtt javítva", () => {
  const cases: Array<[string, string, Record<string, unknown>]> = [
    ["üres caption", "table", table({ caption: "" })],
    ["üres headerTones", "table", table({ headerTones: [] })],
    ["számcella", "table", { headers: ["a", "b", "c"], rows: [[2, 3, 6], ["x", "y", "z"]] }],
    ["null cella", "table", { headers: ["a", "b"], rows: [["x", null]] }],
    ["egy cellával rövidebb sor", "table", { headers: ["a", "b", "c"], rows: [["1", "2", "3"], ["4", "5"]] }],
    ["extra kulcs (tábla)", "table", table({ maxRows: 5, hidden: true })],
    ["üres heading", "ruleBox", { tone: "rule", heading: "", items: ["Az ige cselekvést jelent."] }],
    ["számpont + extra kulcs", "ruleBox", { tone: "tip", items: [12, "pont"], collapsed: true }],
    ["üres example + kártyakulcs", "compareCards", { cards: [{ title: "Jelen", lines: ["most"], example: "", icon: "x" }, { title: 1848, lines: ["régen", 2] }], layout: "grid" }],
  ];
  for (const [name, kind, params] of cases) {
    assert.ok(visualParamProblems(kind, params).length > 0, `${name}: a főág sémája ma kiejti`);
    const { params: fixed, fixes } = normalizeSourceVisualParams(kind, params);
    assert.ok(fixes.length > 0, `${name}: jelzett normalizálás`);
    ok(kind, fixed);
  }
  const padded = normalizeSourceVisualParams("table", { headers: ["a", "b", "c"], rows: [["4", "5"]] }).params as { rows: string[][] };
  assert.deepEqual(padded.rows, [["4", "5", ""]], "a rövid sor üres cellákkal kitöltve, a meglévő cellák változatlanok");
  const numbers = normalizeSourceVisualParams("table", { headers: ["a", "b", "c"], rows: [[2, 3, 6]] }).params as unknown as { rows: string[][] };
  assert.deepEqual(numbers.rows, [["2", "3", "6"]]);
});

test("N1: érvényes paraméter változatlan (ugyanaz az objektum), nem forrás-fajta érintetlen", () => {
  const valid = table();
  const r = normalizeSourceVisualParams("table", valid);
  assert.equal(r.params, valid);
  assert.deepEqual(r.fixes, []);
  const steps = { steps: ["a", "", 3] };
  assert.equal(normalizeSourceVisualParams("process", steps).params, steps);
  assert.equal(normalizeSourceVisualParams("table", "nem objektum").params, "nem objektum");
});

test("N3: a normalizálhatatlan blokk kiesik a mai okkal (hosszabb sor, minden cella üres, 9 pont, 4 kártya)", () => {
  const bad: Array<[string, Record<string, unknown>]> = [
    ["table", { headers: ["a", "b"], rows: [["1", "2", "3"]] }],
    ["table", { headers: ["a", "b"], rows: [["", ""]] }],
    ["ruleBox", { tone: "rule", items: Array.from({ length: 9 }, (_, i) => `pont ${i}`) }],
    ["compareCards", { cards: Array.from({ length: 4 }, (_, i) => ({ title: `k${i}`, lines: ["x"] })) }],
  ];
  for (const [kind, params] of bad) {
    const { lesson, dropped } = dropUndrawableSourceVisuals(lessonOf(animate(kind, params)));
    assert.equal(dropped.length, 1, `${kind}: kiesik`);
    assert.equal(lesson.sections[0].blocks.length, 1);
  }
});

test("N2: a 21–40 soros tábla ≤ 20 soros, azonos fejlécű és sourceVisualId-jú blokkokra bomlik", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => [`${i + 1}.`, `sor ${i + 1}`]);
  assert.equal(SOURCE_TABLE_BLOCK_ROWS, 20);
  assert.deepEqual(splitSourceTable({ headers: ["#", "x"], rows: rows(20) }).length, 1);
  const parts = splitSourceTable({ caption: "Hosszú", headers: ["#", "x"], rows: rows(40) }) as Array<{ caption: string; headers: string[]; rows: string[][] }>;
  assert.deepEqual(parts.map((p) => p.rows.length), [20, 20]);
  assert.deepEqual(parts.map((p) => p.headers), [["#", "x"], ["#", "x"]]);
  assert.deepEqual(parts.flatMap((p) => p.rows), rows(40), "a sorrend és a tartalom a forrásé");
  const { lesson, dropped, normalized, split } = dropUndrawableSourceVisuals(lessonOf(animate("table", { caption: "Hosszú", headers: ["#", "x"], rows: rows(21) }, "v1")));
  assert.deepEqual(dropped, []);
  assert.equal(split, 1);
  assert.equal(normalized, 1);
  const blocks = lesson.sections[0].blocks.slice(1) as Array<{ animKind: string; sourceVisualId?: string; params: { rows: unknown[] } }>;
  assert.deepEqual(blocks.map((b) => [b.animKind, b.sourceVisualId, b.params.rows.length]), [["table", "v1", 20], ["table", "v1", 1]]);
  for (const b of blocks) assert.equal(sourceVisualProblems(b), null);
});

test("N1 + N5: a szerzői lecke normalizált blokkja megmarad és számlálódik; változatlan leckénél ugyanaz az objektum", () => {
  const lesson = lessonOf(animate("table", table({ caption: "" }), "v1"), animate("ruleBox", { tone: "rule", heading: "", items: ["x"] }));
  const r = dropUndrawableSourceVisuals(lesson);
  assert.deepEqual(r.dropped, []);
  assert.equal(r.normalized, 2);
  assert.equal(r.split, 0);
  assert.equal(r.lesson.sections[0].blocks.length, 3);
  assert.equal((r.lesson.sections[0].blocks[1] as { sourceVisualId?: string }).sourceVisualId, "v1");
  const clean = lessonOf(animate("table", table()), animate("process", { steps: ["a", "b"] }));
  const same = dropUndrawableSourceVisuals(clean);
  assert.equal(same.lesson, clean, "nincs mit javítani → ugyanaz az objektum");
  assert.equal(same.normalized, 0);
  const none = lessonOf();
  assert.equal(dropUndrawableSourceVisuals(none).lesson, none);
});

const ctx = { fileNames: ["f.pdf"], conceptIds: new Set(["c1"]) };
const inv = (data: Record<string, unknown>) => ({ id: "t1", kind: "table", page: 1, role: "Az igeidők táblázata", conceptIds: ["c1"], data });

test("N4 (tt J5 a / b / d): a leltár megtartja az üres sarokfejlécű és a számcellás táblát, a csonka sort kitöltve tárolja", () => {
  const corner = sanitizeSourceVisuals([inv({ headers: ["", "jelen", "múlt"], rows: [["én", "írok", "írtam"]] })], ctx);
  assert.deepEqual(corner.dropped, [], "üres sarokfejléc");
  assert.equal(corner.visuals.length, 1);
  const numbers = sanitizeSourceVisuals([inv({ headers: ["a", "b", "c"], rows: [[2, 3, 6]] })], ctx);
  assert.deepEqual(numbers.dropped, [], "számcella");
  assert.deepEqual((numbers.visuals[0].data as { rows: string[][] }).rows, [["2", "3", "6"]]);
  assert.equal(numbers.normalized, 1);
  const short = sanitizeSourceVisuals([inv({ headers: ["a", "b", "c"], rows: [["1", "2"]] })], ctx);
  assert.deepEqual((short.visuals[0].data as { rows: string[][] }).rows, [["1", "2", ""]], "csonka sor kitöltve");
  const allEmpty = sanitizeSourceVisuals([inv({ headers: ["", ""], rows: [["x", "y"]] })], ctx);
  assert.equal(allEmpty.visuals.length, 0, "csupa üres fejléc továbbra is hibás");
  assert.deepEqual(normalizeTableData({ headers: ["a"], rows: [["x"]] }).fixes, []);
});

test("N4: teljes lánc — leltár → blokk-paraméter → sourceVisualProblems = null (üres sarokfejléc, számcella, csonka sor)", () => {
  const { visuals } = sanitizeSourceVisuals([inv({ headers: ["", "jelen", "múlt"], rows: [["én", 1, "írtam"], ["te", "írsz"]] })], ctx);
  assert.equal(visuals.length, 1);
  // A gyártó a leltártétel adatát másolja a blokkba (S3a-1a): fejléc + sorok.
  const data = visuals[0].data as { headers: string[]; rows: string[][] };
  const params = { headers: data.headers, rows: data.rows };
  assert.equal(sourceVisualProblems(animate("table", params, "t1")), null);
});

test("N1: a telemetria-nézet kapusora a normalizált blokkokat és leltártáblákat megnevezi", async () => {
  const { TelemetryRecorder } = await import("../server/studio/single-run/telemetry");
  const { telemetryView } = await import("../shared/run-telemetry");
  const rec = new TelemetryRecorder(null, () => 0);
  assert.deepEqual(telemetryView(rec.snapshot("m")).gates.filter((g) => /ormaliz/.test(g)), [], "normalizálás nélkül nincs sor");
  rec.gates.visualBlocksNormalized = 2; rec.gates.visualsNormalized = 1;
  const gates = telemetryView(rec.snapshot("m")).gates;
  assert.ok(gates.includes("Normalizált (nem kivett) forrás-ábra blokk: 2"), JSON.stringify(gates));
  assert.ok(gates.includes("A vizuális leltár normalizált táblázatai (számcella / rövid sor): 1"), JSON.stringify(gates));
});

test("N1: az ábrafolt (BE) a forrás-tábla apróságait a séma előtt normalizálja, jegyzettel; KI-nél a főág útja (elutasítás)", async () => {
  const { applyVisualPatch } = await import("../server/studio/visual-patch");
  const base = { title: "Igeidők", subject: "magyar", classroom: 5, mapId: "m1", sourceOnly: true, misconceptions: [],
    sections: [{ heading: "Az ige", probaEnabled: true, blocks: [{ kind: "explain", text: "Az ige ideje lehet jelen vagy múlt.", depth: "core", readAloud: true, coversConceptIds: ["c1"] }] }] };
  const inventory = [{ id: "t1", kind: "table", sourceFile: "f.pdf", page: 1, role: "Igeidők", conceptIds: [], verified: "text", data: { headers: ["", "jelen"], rows: [["én", "írok"]] } }];
  const patch = { sections: [{ index: 0, visuals: [{ animKind: "table", sourceVisualId: "t1", caption: "Igeidők", coversConceptIds: ["c1"],
    params: { caption: "", headers: ["", "jelen"], rows: [["én", 1], ["te"]], hidden: true } }] }] };
  const on = applyVisualPatch(base as never, patch, [], { sourceVisualKinds: true, sourceVisuals: inventory as never });
  assert.ok(on);
  assert.equal(on.added, 1, JSON.stringify(on.rejected));
  const block = on.lesson.sections[0].blocks.at(-1) as unknown as { params: { rows: string[][]; caption?: string; hidden?: unknown } };
  assert.deepEqual(block.params.rows, [["én", "1"], ["te", ""]]);
  assert.equal(block.params.hidden, undefined);
  assert.ok(on.notes.some((n) => /normalizálva/.test(n)), JSON.stringify(on.notes));
  const off = applyVisualPatch(base as never, patch, [], { sourceVisualKinds: false });
  assert.equal(off?.added ?? 0, 0, "KI: az új fajta a főág szerint elutasítva");
});

test("review #740: a bontott tábla együtt áll vagy esik; a csupa üres folytatás nem lesz külön blokk", () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => [`${i + 1}.`, `sor ${i + 1}`]);
  // A 21. sor háromcellás (a fejléc kétoszlopos) → az EGÉSZ blokk kiesik, egyetlen kiesési sorral (nincs csonkolt 20 soros tábla).
  const bad = dropUndrawableSourceVisuals(lessonOf(animate("table", { headers: ["#", "x"], rows: [...rows(20), ["21.", "sor", "többlet"]] }, "v1")));
  assert.equal(bad.dropped.length, 1);
  assert.equal(bad.lesson.sections[0].blocks.length, 1, "csak a magyarázat marad");
  assert.equal(bad.normalized, 0);
  // 20 kitöltött + 1 csupa üres sor → egy 20 soros blokk, üres folytatás nélkül.
  const blank = dropUndrawableSourceVisuals(lessonOf(animate("table", { headers: ["#", "x"], rows: [...rows(20), ["", ""]] }, "v1")));
  assert.deepEqual(blank.dropped, []);
  const kept = blank.lesson.sections[0].blocks.slice(1) as Array<{ params: { rows: unknown[] } }>;
  assert.deepEqual(kept.map((k) => k.params.rows.length), [20]);
  assert.equal(splitSourceTable({ headers: ["a"], rows: [...rows(20).map((r) => [r[0]]), [""], [" "]] }).length, 1);
});

test("review #740: a javítási út (drawableCandidate) kiesés nélkül is a normalizált jelöltet adja tovább", async () => {
  const { drawableCandidate } = await import("../server/studio/undrawable-visuals");
  const lesson = { ...lessonOf(animate("table", { headers: ["a", "b", "c"], rows: [[2, 3, 6]] }, "v1")), title: "t" };
  const r = drawableCandidate(lesson as never);
  assert.deepEqual(r.dropped, []);
  assert.deepEqual((r.lesson.sections[0].blocks[1] as unknown as { params: { rows: string[][] } }).params.rows, [["2", "3", "6"]]);
  const clean = lessonOf(animate("table", table()));
  assert.equal(drawableCandidate(clean as never).lesson, clean, "változatlan leckénél ugyanaz az objektum");
});
