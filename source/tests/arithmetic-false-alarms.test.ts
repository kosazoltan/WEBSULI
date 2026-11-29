import { test } from "node:test";
import assert from "node:assert/strict";
import { falseArithmeticClaims } from "../server/studio/tools/arithmetic-claims";
import { referenceValueProblems, type TypedAnswer } from "../shared/answer-value";

/*
 * P-029 S4a (terv: docs/specs/2026-11-18-tananyag-gyartas-minoseg.md „S4a”, végrehajtás: 547. sor) — a számolási ellenőrző
 * hamis riasztásai. A bal oldali esetek helyes állítások / helyes referenciák: nem adhatnak hibát. Az ellenpróbák valódi
 * hibák: továbbra is hibát kell adniuk (a javítás nem némíthatja el az ellenőrzőt).
 */

const CORRECT_CLAIMS = [
  "49 = 7²",
  "168 = 2³ · 3 · 7",
  "12 = 2² · 3",
  "45 = 5 · 3²",
  "2^3 = 8",
  "CO2 = 44",
  "CH4 = 16",
  "O2 = 32",
  "ΔH1 = −120 kJ/mol",
  "Q1 = −200 kJ",
  "E2 = −70",
];

for (const claim of CORRECT_CLAIMS) {
  test(`S4a hamis riasztás nélkül: „${claim}”`, () => {
    assert.deepEqual(falseArithmeticClaims(claim), []);
  });
}

test("S4a: mondatba ágyazva sem riaszt (kitevő, vegyjel, indexelt jel)", () => {
  const text = "A 168 prímtényezős alakja: 168 = 2³ · 3 · 7. A szén-dioxid moláris tömege CO2 = 44 g/mol, és ΔH1 = −120 kJ/mol.";
  assert.deepEqual(falseArithmeticClaims(text), []);
});

const FALSE_CLAIMS = ["7 · 8 = 54", "49 = 6²", "2³ = 9", "3/4 + 1/4 = 2", "2^3 = 9", "12 = 2² · 5"];

for (const claim of FALSE_CLAIMS) {
  test(`S4a ellenpróba (valódi hiba marad): „${claim}”`, () => {
    assert.equal(falseArithmeticClaims(claim).length, 1, `hibát kell adnia: ${claim}`);
  });
}

test("S4a ellenpróba: a kitevős tag helyes értéke szerepel a hibaüzenetben", () => {
  assert.match(falseArithmeticClaims("49 = 6²")[0], /helyesen: 49/);
  assert.match(falseArithmeticClaims("2³ = 9")[0], /helyesen: 8/);
});

const num = (value: string): TypedAnswer => ({ part: "a", kind: "number", value });
const CORRECT_REFERENCES: Array<[string, TypedAnswer]> = [
  ["A térkép méretaránya 1 : 50 000. Hány méter a valóságban 4 cm?", num("2000")],
  ["Írd át törtalakba: 4 2/7", { part: "a", kind: "fraction", value: "30/7" }],
  ["A fa évente 10–11 cm-t nő. Mennyit nő 20 év alatt legalább?", num("200")],
  ["Bontsd fel a zárójelet a −3(x − 4) kifejezésben", { part: "a", kind: "polynomial", value: "−3x + 12", form: "expanded" }],
];

for (const [q, answer] of CORRECT_REFERENCES) {
  test(`S4a helyes referencia nem hibás: „${q}” → ${answer.value}`, () => {
    assert.deepEqual(referenceValueProblems({ id: "t1", q, typedAnswers: [answer] }), []);
  });
}

test("S4a ellenpróba: „Mennyi 12 · 12?” + 124 referencia hibás marad", () => {
  const problems = referenceValueProblems({ id: "t1", q: "Mennyi 12 · 12?", typedAnswers: [num("124")] });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /144/);
});

test("S4a ellenpróba: valódi kivonás és osztás a kérdésben továbbra is ítélt", () => {
  assert.equal(referenceValueProblems({ id: "t1", q: "Mennyi 20 − 7?", typedAnswers: [num("12")] }).length, 1);
  assert.equal(referenceValueProblems({ id: "t1", q: "Mennyi 84 : 4?", typedAnswers: [num("20")] }).length, 1);
  assert.deepEqual(referenceValueProblems({ id: "t1", q: "Mennyi 84 : 4?", typedAnswers: [num("21")] }), []);
});

// Review #709 (Vercel + Codex P2): a kis tizedes alap hatványa („0,01^4”) exponenciális szöveg lenne, amit a közös kiértékelő
// „1 − 8”-ként olvas — a nem tizedes alakban ábrázolható hatványt a lánc nem ítéli meg.
test("S4a review #709: kis hatványérték nem ad hamis riasztást", () => {
  assert.deepEqual(falseArithmeticClaims("0,01^4 = 0,00000001"), []);
  assert.deepEqual(falseArithmeticClaims("0,1² = 0,01"), []);
  assert.deepEqual(falseArithmeticClaims("0,5³ = 0,125"), []);
  assert.equal(falseArithmeticClaims("0,5³ = 0,25").length, 1, "valódi hiba marad");
});

// Review #709 (Codex P2): az „a” lehet valódi változó is („a +2(x + 1)”) — kétértelmű esetben az ellenőrzés tartózkodik: csak akkor
// hiba, ha sem a névelős, sem a változós olvasat nem egyezik a referenciával.
const poly = (value: string): TypedAnswer => ({ part: "a", kind: "polynomial", value, form: "expanded" });
test("S4a review #709: a változóként írt „a” nem tűnik el", () => {
  assert.deepEqual(referenceValueProblems({ id: "t1", q: "Egyszerűsítsd: a +2(x + 1)", typedAnswers: [poly("a + 2x + 2")] }), []);
});
test("S4a review #709 ellenpróba: egyik olvasattal sem egyező referencia hibás marad", () => {
  assert.equal(referenceValueProblems({ id: "t1", q: "Bontsd fel a zárójelet a −3(x − 4) kifejezésben", typedAnswers: [poly("−3x − 12")] }).length, 1);
  assert.equal(referenceValueProblems({ id: "t1", q: "Egyszerűsítsd: a +2(x + 1)", typedAnswers: [poly("a + 2x + 3")] }).length, 1);
});
