import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fractionOperationClaims,
  fractionTableClaims,
  htmlFractionOperationClaims,
  lessonFractionOperationProblems,
  fractionRowSourceClaim,
} from "../server/studio/tools/fraction-operation-claims";
import { falseArithmeticClaims } from "../server/studio/tools/arithmetic-claims";
import { arithmeticSourceCorrections } from "../server/studio/source-corrections";
import { verifyLessonMethodHtml } from "../server/improve/verify-lesson-method";

/*
 * P-029-TABLA-ARITMETIKA (terv: docs/specs/2026-11-30-p029-tabla-aritmetika.md) — a „bővítve k-val: c/d” szerkezet, a
 * táblázatsor és a fejléces táblázat törtművelet-hibája. Mért eset (S10, D:/tmp/s10/JELENTES.md 2.3): a forrás „3/4 bővítve
 * 3-mal: 9/16” hibája (helyesen 9/12) szó szerint a lecke tananyagába került.
 */

const S10_LESSON_SENTENCE = "A 3/4 táblázatbeli alakjai a következő oszlopokban olvashatók: 2-vel: 6/8; 3-mal: 9/16; 4-gyel: 12/16.";

const WRONG: Array<[string, string]> = [
  [S10_LESSON_SENTENCE, "9/12"],
  ["3/4 bővítve 3-mal: 9/16", "9/12"],
  ["A 3/4-et 3-mal bővítve 9/16-ot kapunk.", "9/12"],
  ["12/16 egyszerűsítve 4-gyel: 3/8", "3/4"],
  ["Az 5/10 öttel egyszerűsítve 1/5.", "1/2"],
  ["3/4 | ×3 | 9/16", "9/12"],
  ["8/12 | :4 | 2/4", "2/3"],
  ["tört | bővítve 2-vel | bővítve 3-mal | bővítve 4-gyel\n1/2 | 2/4 | 3/6 | 4/8\n2/3 | 4/6 | 6/9 | 8/12\n3/4 | 6/8 | 9/16 | 12/16", "9/12"],
];

for (const [text, expected] of WRONG) {
  test(`hibás törtművelet felismerve: „${text.split("\n").at(-1)}”`, () => {
    const found = fractionOperationClaims(text);
    assert.equal(found.length, 1, JSON.stringify(found));
    assert.match(found[0], new RegExp(`helyesen: ${expected.replace("/", "\\/")}`));
  });
}

const RIGHT = [
  "A 2/3 bővített alakjai: 2-vel 4/6, 3-mal 6/9, 4-gyel 8/12.",
  "A 3/4 táblázatbeli alakjai: 2-vel: 6/8; 3-mal: 9/12; 4-gyel: 12/16.",
  "3/4 bővítve 3-mal: 9/12",
  "A 3/4-et 3-mal bővítve 9/12-t kapunk.",
  "12/16 egyszerűsítve 4-gyel: 3/4",
  "Az 1/2 alakjai: 2-vel 2/4, 3-mal 3/6, 10-zel 10/20, 100-zal 100/200.",
  "Bővítsük a 2/3-ot 4-gyel, majd a 3/4-et 3-mal: 8/12 és 9/12.",
  // kulcsszó nélkül nem törtművelet-állítás
  "A dobozt 3-mal: 9/16 arányban osztjuk.",
  "3/4 | ×3 | 9/12",
  "tört | bővítve 2-vel | bővítve 3-mal\n1/2 | 2/4 | 3/6\n2/3 | 4/6 | 6/9",
  // a S10 forrás helyes mintái (S4a 13 minta része)
  "3/4 = 6/8", "2/3 = 8/12 és 3/4 = 9/12", "6/9 = 2/3", "12/16 = 3/4", "1/2 + 1/4 = 3/4", "5/8 > 3/8",
  "Egy feladatsor 3–5 percig tart.", "a fiúk és lányok aránya 2:3",
];

for (const text of RIGHT) {
  test(`helyes törtművelet, nincs riasztás: „${text.split("\n").at(-1)}”`, () => {
    assert.deepEqual(fractionOperationClaims(text), []);
  });
}

test("falseArithmeticClaims a bővítési hibát is jelenti (bank / katalógus)", () => {
  assert.equal(falseArithmeticClaims("3/4 bővítve 3-mal: 9/16").length, 1);
  assert.deepEqual(falseArithmeticClaims("3/4 bővítve 3-mal: 9/12"), []);
});

test("fejléces táblázat (headers/rows): csak a hibás cella", () => {
  const found = fractionTableClaims(["tört", "bővítve 2-vel", "bővítve 3-mal", "bővítve 4-gyel"], [["1/2", "2/4", "3/6", "4/8"], ["3/4", "6/8", "9/16", "12/16"]]);
  assert.deepEqual(found, ["3/4 bővítve 3-mal: 9/16 (helyesen: 9/12)"]);
  assert.deepEqual(fractionTableClaims(["név", "pont"], [["Anna", "3/4"]]), []);
});

test("HTML-táblázat a lecke tartalmában", () => {
  const html = `<h2>Egyenlő törtek</h2><table>
 <tr><th>tört</th><th>bővítve 2-vel</th><th>bővítve 3-mal</th><th>bővítve 4-gyel</th></tr>
 <tr><td>2/3</td><td>4/6</td><td>6/9</td><td>8/12</td></tr>
 <tr><td>3/4</td><td>6/8</td><td>9/16</td><td>12/16</td></tr>
</table><p>A 3/4 bővítve 2-vel: 6/8.</p>`;
  const found = htmlFractionOperationClaims(html);
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.match(found[0], /9\/16 \(helyesen: 9\/12\)/);
  assert.deepEqual(htmlFractionOperationClaims(html.replace("9/16", "9/12")), []);
});

test("lecke 3. állomás: tanítás szövege és táblázat-blokk", () => {
  const lesson = {
    sections: [
      { heading: "Bővítés", blocks: [{ kind: "explain", text: S10_LESSON_SENTENCE }] },
      { heading: "Táblázat", blocks: [{ kind: "animate", animKind: "table", params: { headers: ["tört", "×2", "×3"], rows: [["3/4", "6/8", "9/16"]] } }] },
      { heading: "Jó", blocks: [{ kind: "example", problem: "Bővítsd a 2/3-ot 3-mal!", steps: ["2/3 bővítve 3-mal: 6/9"], answer: "6/9" }] },
    ],
  };
  const problems = lessonFractionOperationProblems(lesson);
  assert.equal(problems.length, 2, JSON.stringify(problems));
  assert.match(problems[0], /^1\. fejezet/);
  assert.match(problems[1], /^2\. fejezet/);
});

test("forrás: a táblázatsor-idézet hibás cellája helyesbítés lesz", () => {
  const ctx = { term: "A 3/4 táblázatbeli alakjai", definition: "A forrás táblázatának 3/4 sorában a 2-vel, 3-mal és 4-gyel bővített oszlopban rendre 6/8, 9/16 és 12/16 szerepel." };
  assert.deepEqual(fractionRowSourceClaim("3/4 | 6/8 | 9/16 | 12/16", ctx), { expression: "3/4 bővített alakja", written: "9/16", expected: "9/12" });
  assert.equal(fractionRowSourceClaim("2/3 | 4/6 | 6/9 | 8/12", ctx), null);
  assert.equal(fractionRowSourceClaim("3/4 | 6/8 | 9/16", { term: "Pontszámok", definition: "a dolgozatok eredménye" }), null);
  const fixes = arithmeticSourceCorrections([{ localId: "haromnegyed_alakjai", term: ctx.term, definition: ctx.definition, quote: "3/4 | 6/8 | 9/16 | 12/16" }]);
  assert.equal(fixes.length, 1);
  assert.deepEqual(fixes[0].studentError, { expression: "3/4 bővített alakja", written: "9/16", expected: "9/12" });
  assert.match(fixes[0].definition ?? "", /9\/12/);
  assert.deepEqual(arithmeticSourceCorrections([{ localId: "x", term: ctx.term, definition: ctx.definition, quote: "2/3 | 4/6 | 6/9 | 8/12" }]), []);
});

test("javított HTML-lecke ellenőrzése jelzi a táblázat hibás celláját", () => {
  const table = "<table><tr><th>tört</th><th>bővítve 3-mal</th></tr><tr><td>3/4</td><td>9/16</td></tr></table>";
  assert.ok(verifyLessonMethodHtml(table).problems.some((p) => /Hibás törtművelet a tananyagban: 3\/4 bővítve 3-mal: 9\/16/.test(p)));
  assert.ok(!verifyLessonMethodHtml(table.replace("9/16", "9/12")).problems.some((p) => /törtművelet/.test(p)));
});

test("review #716: címkézett negatív példa nem riaszt, a lépéssor előző eredménye alaptört", () => {
  assert.deepEqual(fractionOperationClaims("Gyakori hiba: 3/4 bővítve 3-mal: 9/16. Ez hibás, a helyes alak 9/12."), []);
  assert.deepEqual(fractionOperationClaims("Figyeld meg! 3/4 bővítve 3-mal: 9/16. Ez téves, mert a nevezőt is 3-mal kell szorozni."), []);
  assert.deepEqual(fractionOperationClaims("A 3/4-et bővítjük 3-mal: 9/12, majd egyszerűsítjük 3-mal: 3/4."), []);
  // párhuzamos felsorolásban a korábbi tétel eredménye nem alap: 2/4 · 3 = 6/12, de 1/2 · 3 = 3/6
  assert.deepEqual(fractionOperationClaims("Az 1/2 alakjai: 2-vel 2/4, 3-mal 6/12."), ["1/2 bővítve 3-mal: 6/12 (helyesen: 3/6)"]);
  // a negatív példa jelölése csak a szomszédos tagmondatra hat
  assert.equal(fractionOperationClaims("Gyakori hiba a nevező elfelejtése. Jó példa. Másik példa. 3/4 bővítve 3-mal: 9/16.").length, 1);
});

test("review #716: soronként írt HTML-cellák is egy táblázatsor", () => {
  const html = "<table>\n<tr>\n<th>tört</th>\n<th>bővítve 3-mal</th>\n</tr>\n<tr>\n<td>3/4</td>\n<td>9/16</td>\n</tr>\n</table>";
  assert.deepEqual(htmlFractionOperationClaims(html), ["3/4 bővítve 3-mal: 9/16 (helyesen: 9/12)"]);
});
