import { test } from "node:test";
import assert from "node:assert/strict";
import { falseArithmeticClaims } from "../server/studio/tools/arithmetic-claims";

/*
 * P-029-S4A-SZAZALEK-HAMIS (terv: docs/specs/2026-12-06-szamolas-szazalek-toldalek.md) — a százalékszámítás bevett írásmódja
 * („rész / egész · 100 = N%”, toldalékkal is: „5%-os”, „5%-kal”, „5%-a”) helyes állítás. Mért (Render 2026-12-04 09:49):
 * „10 / 200 · 100 = 5 (helyesen: 5)” hamis jelzés → fölösleges fizetős javítókör. Az ellenpróbák valódi hibák: továbbra is
 * jelezniük kell.
 */

const CORRECT_PERCENT_CLAIMS = [
  // Measured production text (Render log 2026-12-04 09:49).
  "10 / 200 · 100 = 5%-os",
  "10 / 200 · 100 = 5%",
  "10 / 200 · 100 = 5 %",
  "10 / 200 · 100 = 5 %-os",
  "10 / 200 · 100 = 5%-kal",
  "10 / 200 · 100 = 5%-a",
  "5 / 200 · 100 = 2,5%-os",
  "A kedvezmény 10 / 200 · 100 = 5%-os.",
  "100 · 10 / 200 = 5%",
  "1 / 100 * 2 = 2%",
  "1 / 100 * 2 * 100 = 2%",
  "10 / 200 × 100 = 5%",
  // Live DB samples (2026-12-06, read-only).
  "0,1948 · 100 = 19,48%.",
  "68,4 g hidrogén-klorid 500 g oldatban: 68,4 : 500 · 100 = 13,68 %.",
  "112 / 160 · 100 =   70% .",
  "60 g, oldat 300 g + 100 g = 400 g, 60 / 400 · 100 = 15%.",
  // The existing hundredths reading stays valid.
  "1/2 = 0,5 = 50%",
  "10 / 200 = 0,05 = 5%",
];

for (const claim of CORRECT_PERCENT_CLAIMS) {
  test(`százalék hamis riasztás nélkül: „${claim}”`, () => {
    assert.deepEqual(falseArithmeticClaims(claim), []);
  });
}

const CORRECT_SUFFIXED_NUMBERS = ["25 : 5 = 5-tel", "3 · 4 = 12-es", "6 · 8 = 48-at"];

for (const claim of CORRECT_SUFFIXED_NUMBERS) {
  test(`toldalékos szám hamis riasztás nélkül: „${claim}”`, () => {
    assert.deepEqual(falseArithmeticClaims(claim), []);
  });
}

const FALSE_CLAIMS: Array<[string, RegExp]> = [
  ["1 / 100 * 2 = 0,02%", /helyesen: 0\.02\)/],
  ["1 : 100 · 2 = 0,02%", /helyesen: 0\.02\)/],
  ["2 · 100² = 20000%", /helyesen: 20000\)/],
  ["2 · 100 ^ 2 = 20000%", /helyesen: 20000\)/],
  ["2 · 100 000 = 200000%", /helyesen: 200000\)/],
  ["10 / 200 · 100 = 6%-os", /helyesen: 5\)/],
  ["10 / 200 · 100 = 6%", /helyesen: 5\)/],
  ["5 / 200 · 100 = 3,5%-os", /helyesen: 2\.5\)/],
  // Neither reading matches (5 ≠ 0,05 and 5 ≠ 0,0005).
  ["10 / 200 · 100 = 0,05%", /helyesen: 5\)/],
  // No explicit "· 100" factor: the raw reading is not allowed, 1% = 0,01 ≠ 1.
  ["0,5 · 2 = 1%", /helyesen: 1\)/],
  ["1/2 = 0,5 = 5%", /helyesen: 0\.5\)/],
  // Live DB sample of a genuinely wrong claim.
  ["1/4 = 0,14 = 14%", /helyesen: 0\.25\)/],
  ["3 · 4 = 13-as", /helyesen: 12\)/],
];

for (const [claim, expected] of FALSE_CLAIMS) {
  test(`ellenpróba — hibás marad: „${claim}”`, () => {
    const problems = falseArithmeticClaims(claim);
    assert.equal(problems.length, 1, JSON.stringify(problems));
    assert.match(problems[0], expected);
  });
}
