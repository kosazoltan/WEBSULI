import { test } from "node:test";
import assert from "node:assert/strict";
import { spokenHu } from "../shared/hu-numbers";
import { speechDistance } from "../server/lesson-clips";
import { estimateNarrationMs } from "../server/lesson-clips-code";

// Spec: docs/specs/2026-12-02-kisfilm-hang-elevenlabs.md (KISFILM-HANG-TERMESZETES) — Hungarian spoken forms before the voice,
// for every provider. Cases come from the measured pronunciation errors (D:/tmp/kisfilm-hang/JELENTES.md 3.2).

test("measured sentence 2 (chemistry): formulas and ions are read with Hungarian letter names", () => {
  assert.equal(
    spokenHu("A HCl protont ad a víznek: a HCl a sav, a víz a bázis. Párok: HCl és Cl mínusz, H3O plusz és H2O."),
    "A há-cé-el protont ad a víznek: a há-cé-el a sav, a víz a bázis. Párok: há-cé-el és cé-el mínusz, há-három-o plusz és há-kettő-o.",
  );
});

test("measured sentence 3 (units, decimals): km/h, km-t, 0,5", () => {
  assert.equal(
    spokenHu("Az első 30 percben 20 km-t tett meg, ez 0,5 óra. Az átlagsebesség 20 km osztva 0,5 órával, azaz 40 km/h."),
    "Az első harminc percben húsz kilométert tett meg, ez nulla egész öt tized óra. Az átlagsebesség húsz kilométer osztva nulla egész öt tized órával, azaz negyven kilométer per óra.",
  );
});

test("formulas: subscripts (Unicode and ASCII digits), multi-digit, allow-listed upper-case formulas", () => {
  assert.equal(spokenHu("H₂O"), "há-kettő-o");
  assert.equal(spokenHu("Na₂CO₃ és H₂SO₄"), "en-á-kettő-cé-o-három és há-kettő-es-o-négy");
  assert.equal(spokenHu("CO2, O2, H2"), "cé-o-kettő, o-kettő, há-kettő");
  assert.equal(spokenHu("C12H22O11"), "cé-tizenkettő-há-huszonkettő-o-tizenegy");
  assert.equal(spokenHu("NaCl, NaOH, KOH, CO"), "en-á-cé-el, en-á-o-há, ká-o-há, cé-o");
});

test("ions: superscript and ASCII charges", () => {
  assert.equal(spokenHu("Cl⁻ és Na⁺"), "cé-el mínusz és en-á plusz");
  assert.equal(spokenHu("Ca²⁺ és SO₄²⁻."), "cé-á kettő plusz és es-o-négy kettő mínusz.");
  assert.equal(spokenHu("H3O+ és Cl-."), "há-három-o plusz és cé-el mínusz.");
});

test("formula + case suffix joins; a compound word keeps the hyphen", () => {
  assert.equal(spokenHu("HCl-t és H2O-ban"), "há-cé-elt és há-kettő-oban");
  assert.equal(spokenHu("NaOH-oldat, Cl-ion"), "en-á-o-há-oldat, cé-el-ion");
});

test("not formulas: Hungarian words, single letters, Roman numerals, acronyms of single-letter symbols", () => {
  for (const s of ["Na, nézzük!", "Te is látod?", "Be kell látni.", "Ne félj!", "IV. Béla és VI. Károly", "USA", "NATO", "OK", "Nap", "a C pont", "Wegener", "Ti is jöttök?", "Fontos: Ne keverd össze a két szót!", "Kérdés: Te is kipróbálod?"]) assert.equal(spokenHu(s), s, s);
  // a capitalised symbol inside a sentence is the element
  assert.equal(spokenHu("Egy Na atom"), "Egy en-á atom");
});

test("units after a number: km/h, m/s, m/s², kg, °C, °, %, m²; case suffixes join (óra → órá)", () => {
  assert.equal(spokenHu("40 km/h-val"), "negyven kilométer per órával");
  assert.equal(spokenHu("10 m/s és 9,8 m/s²"), "tíz méter per szekundum és kilenc egész nyolc tized méter per szekundum négyzet");
  assert.equal(spokenHu("3 kg, 20 °C, 90°, 5 m²"), "három kilogramm, húsz Celsius-fok, kilencven fok, öt négyzetméter");
  assert.equal(spokenHu("15% és 20 %-kal"), "tizenöt százalék és húsz százalékkal");
  assert.equal(spokenHu("−5 °C-on"), "mínusz öt Celsius-fokon");
  assert.equal(spokenHu("a hőmérséklet -3 fok"), "a hőmérséklet mínusz három fok");
  // no number before → unchanged; a hyphen between numbers stays
  assert.equal(spokenHu("a km/h mértékegység"), "a km/h mértékegység");
  assert.equal(spokenHu("g értéke 9,8"), "g értéke kilenc egész nyolc tized");
});

test("decimals: két egész (not kettő egész); years keep the old behaviour", () => {
  assert.equal(spokenHu("0,5"), "nulla egész öt tized");
  assert.equal(spokenHu("2,25"), "két egész huszonöt század");
  assert.equal(spokenHu("22,5"), "huszonkét egész öt tized");
  assert.equal(spokenHu("2 alma"), "kettő alma");
  assert.equal(spokenHu("Wegener 1912-ben"), "Wegener ezerkilencszáztizenkettő-ben");
});

test("hear gate is symmetric: the written and the spoken form of a formula match letter for letter", () => {
  assert.equal(speechDistance("A HCl sav, 40 km/h.", "A há-cé-el sav, negyven kilométer per óra."), 0);
  assert.equal(speechDistance("A HCl sav.", "A HCl sav."), 0);
});

test("#754: the narration estimate counts the TRANSFORMED (spoken) length", () => {
  const steps = [{ say: "A HCl és a H2O, 40 km/h." }] as Parameters<typeof estimateNarrationMs>[0];
  const spoken = spokenHu(steps[0].say);
  assert.ok(spoken.includes("há-cé-el") && spoken.includes("kilométer per óra"), spoken);
  assert.equal(estimateNarrationMs(steps), 1080 + 78 * spoken.length);
});

test("tört: „3/4” → „három negyed” (a perjeles alakot a hangmodell „három per négy”-nek olvasta, mérve 2026-12-29)", () => {
  for (const [written, spoken] of [["3/4 és 9/12", "három negyed és kilenc tizenketted"], ["18/24, 14/35", "tizennyolc huszonnegyed, tizennégy harmincötöd"], ["1/2 meg 2/5", "egy ketted meg két ötöd"],
    ["3/4-nek a harmada", "három negyednek a harmada"], ["5/100, 7/20, 1/10, 1/1000", "öt század, hét huszad, egy tized, egy ezred"]]) assert.equal(spokenHu(written), spoken);
  // nem tört: tanév, sebesség, nulla vagy egy nevező
  for (const t of ["2026/27", "3/0", "3/1", "1/2/3"]) assert.doesNotMatch(spokenHu(t), /ketted|harmad|heted/, t);
});
