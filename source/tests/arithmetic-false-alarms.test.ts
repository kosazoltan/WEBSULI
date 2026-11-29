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
