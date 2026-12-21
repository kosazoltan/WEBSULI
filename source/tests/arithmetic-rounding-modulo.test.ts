import { test } from "node:test";
import assert from "node:assert/strict";
import { falseArithmeticClaims } from "../server/studio/tools/arithmetic-claims";

/*
 * P-029-S4A-SZAZALEK-HAMIS 2. kör + ARITM-MODULO-HAMIS (terv: docs/specs/2026-12-06-szamolas-szazalek-toldalek.md, „2. kör”).
 * Tulajdonosi döntés (2026-12-06): a kerekített „=” eredmény elfogadott, ha a kiírt tizedesjegyekre kerekítve egyezik; egész
 * eredménynél szigorú marad. Mért (élő DB, csak olvasva): 22 kerekítéses és 19 maradékos-osztás („0 % 2 = 0”) hamis jelzés.
 */

const ACCEPTED_ROUNDED = [
  // Live DB samples (2026-12-06, read-only): 2,158… written at 2 decimals.
  "15 / 695 · 100 = 2,16%",
  "a) Tömegszázalék: 15 / 695 · 100 = 2,16%.",
  "15 / 695 · 100 = 2,2%",
  "105,93 : 1063 · 100 = 9,97 %.",
  "50 : 32 = 1,56",
  "70 : 98 = 0,714",
  "1/3 = 0,33",
  "1/3 = 0,3333",
  "2/3 = 0,67",
  // Hundredths reading of a percent: 1 : 3 = 0,3333… → 33,3% at 1 written decimal.
  "1 : 3 = 33,3%",
  // A longer decimal refined to fewer written decimals in a chain.
  "15 / 695 · 100 = 2,158 = 2,16%",
];

for (const claim of ACCEPTED_ROUNDED) {
  test(`kerekített eredmény elfogadva: „${claim}”`, () => {
    assert.deepEqual(falseArithmeticClaims(claim), []);
  });
}

const ROUNDING_ERRORS: Array<[string, RegExp]> = [
  ["15 / 695 · 100 = 2,15%", /helyesen: 2\.158273\)/],
  ["1/3 = 0,34", /helyesen: 0\.3333/],
  // Truncated instead of rounded: 0,666… → 0,67, not 0,66.
  ["2/3 = 0,66", /helyesen: 0\.6666/],
  // Integer results stay strict (rounding to 0 decimals would be too loose).
  ["15 / 695 · 100 = 2%", /helyesen: 2\.158273\)/],
  ["45 : 12 = 3", /helyesen: 3\.75\)/],
  ["1 : 3 = 33%", /helyesen: 0\.3333/],
  // The hundredths reading keeps its precision: 33,4% = 0,334 ≠ 0,3333… at 3 decimals.
  ["1 : 3 = 33,4%", /helyesen: 0\.3333/],
  // Two literals with the same number of decimals are compared exactly.
  ["2,16 = 2,17", /helyesen: 2\.16\)/],
  // Live DB real errors stay flagged.
  ["1/4 = 0,14 = 14%", /helyesen: 0\.25\)/],
  ["1/4 = 0,4 = 40%", /helyesen: 0\.25\)/],
];

for (const [claim, expected] of ROUNDING_ERRORS) {
  test(`kerekítve sem egyezik — hiba marad: „${claim}”`, () => {
    const problems = falseArithmeticClaims(claim);
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.match(problems[0], expected);
  });
}

const CORRECT_MODULO = [
  "0 % 2 = 0",
  "7 % 3 = 1",
  "10 % 4 = 2",
  "7%3 = 1",
  "1 000 % 3 = 1",
  "1\u00a0000 % 3 = 1",
  "1\u202f000 % 3 = 1",
  "1 001 % 1 000 = 1",
  // Live DB samples (programming lesson, 2026-12-06, read-only).
  "i % 3 kiszámolása: 0 % 3 = 0, 1 % 3 = 1, 2 % 3 = 2, 3 % 3 = 0, 4 % 3 = 1, 5 % 3 = 2, 6 % 3 = 0.",
  "Az i % 2 az i kettővel való osztásának maradéka: 0 % 2 = 0, 1 % 2 = 1, 2 % 2 = 0, 3 % 2 = 1, 4 % 2 = 0, 5 % 2 = 1.",
  // Ambiguous forms are not judged (the left operand is not a lone integer, or the spacing is asymmetric).
  "(i + 1) % 3 = 0",
  "x % 2 = 0",
  "2 · 7 % 3 = 2",
  "Az ár 20% 3 = 5 nap alatt",
];

for (const claim of CORRECT_MODULO) {
  test(`maradékos osztás hamis riasztás nélkül: „${claim}”`, () => {
    assert.deepEqual(falseArithmeticClaims(claim), []);
  });
}

const MODULO_ERRORS: Array<[string, RegExp]> = [
  ["1 000 % 3 = 0", /^1000 % 3 = 0 \(helyesen: 1\)$/],
  ["1 001 % 1 000 = 0", /^1001 % 1000 = 0 \(helyesen: 1\)$/],
  ["7 % 3 = 2", /^7 % 3 = 2 \(helyesen: 1\)$/],
  ["10 % 4 = 3", /^10 % 4 = 3 \(helyesen: 2\)$/],
  ["0 % 2 = 0, 1 % 2 = 0", /^1 % 2 = 0 \(helyesen: 1\)$/],
];

for (const [claim, expected] of MODULO_ERRORS) {
  test(`maradékos osztás — valódi hiba marad: „${claim}”`, () => {
    const problems = falseArithmeticClaims(claim);
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.match(problems[0], expected);
  });
}
