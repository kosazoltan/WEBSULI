import test from "node:test";
import assert from "node:assert/strict";
import fixture from "./fixtures/s10-forrasleltar-egyfajl.json";
import { sanitizeSourceVisuals } from "../shared/source-visuals";

/* docs/specs/2026-11-30-p028-sourcefile-ures.md: egyfájlos PDF-nél a modell `"sourceFile": ""`-t ír (a csatolmány nevét szövegben
   nem kapja) — a leltár ettől nem eshet ki. A fixture a modell S10-ben tárolt nyers válasza (fizetős generálás nélkül). */

type Sample = { fileName: string; conceptIds: string[]; visuals: unknown[] };
const run = (s: Sample, fileNames = [s.fileName]) => sanitizeSourceVisuals(s.visuals, { fileNames, conceptIds: new Set(s.conceptIds) });
const sourceFileDrops = (r: ReturnType<typeof run>) => r.dropped.filter((d) => /sourceFile/.test(d.reason));

test("E1: S10 törtek — egy fájlnál az üres sourceFile a fájl neve, 9/9 tétel megmarad", () => {
  const s = fixture.tortek as Sample;
  assert.equal(s.visuals.length, 9);
  assert.ok(s.visuals.every((v) => (v as { sourceFile?: unknown }).sourceFile === ""), "a fixture a hibás modellkimenetet őrzi");
  const r = run(s);
  assert.deepEqual(r.dropped, []);
  assert.equal(r.visuals.length, 9);
  assert.ok(r.visuals.every((v) => v.sourceFile === "tortek.pdf"));
});

test("E2: S10 szavak szerkezete — nincs sourceFile okú kiesés, a megmaradt + más okú kiesés = 11", () => {
  const s = fixture.szavak as Sample;
  const r = run(s);
  assert.deepEqual(sourceFileDrops(r), []);
  assert.equal(r.visuals.length + r.dropped.length, 11);
  assert.ok(r.visuals.length >= 10, `megmaradt: ${r.visuals.length}`);
  assert.ok(r.visuals.every((v) => v.sourceFile === "szavak-szerkezete.pdf"));
});

test("E3: null / szóköz egy fájlnál kitöltődik; több fájlnál az üres név kiesik; egy fájlnál a más név hibás marad", () => {
  const item = (fixture.tortek as Sample).visuals[0] as Record<string, unknown>;
  const one = { fileNames: ["tortek.pdf"], conceptIds: new Set<string>() };
  for (const sourceFile of [null, "   ", "", undefined]) {
    const r = sanitizeSourceVisuals([{ ...item, sourceFile }], one);
    assert.equal(r.visuals[0]?.sourceFile, "tortek.pdf", String(sourceFile));
  }
  const two = { fileNames: ["tortek.pdf", "masik.pdf"], conceptIds: new Set<string>() };
  assert.match(sanitizeSourceVisuals([{ ...item, sourceFile: "" }], two).dropped[0]?.reason ?? "", /^hibás alak: sourceFile/);
  assert.equal(sanitizeSourceVisuals([{ ...item, sourceFile: "masik.pdf" }], two).visuals.length, 1);
  assert.match(sanitizeSourceVisuals([{ ...item, sourceFile: "kitalalt.pdf" }], one).dropped[0]?.reason ?? "", /^nem létező forrásfájl/);
});
