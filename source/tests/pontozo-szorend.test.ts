import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { evaluateOpenAnswer, missingPhrases } from "../shared/lesson-experience-score";
import { LESSON_HTML_SPEC_V74 } from "../server/ai/lesson-html-spec";
import type { OpenTask } from "../shared/lesson-experience";

/*
 * Spec docs/specs/2026-12-06-pontozo-szorend.md (PONTOZO-SZOREND-MERES): a helyes, de más szórendű (magyar) vagy ragozott
 * (tulajdonnév, mértékegység) válasz ne kapjon részpontot — a rossz válaszra a pontozó nem lehet lazább.
 * Az esetek a mért élő feladatokból valók (P7C Buszok 12-02, grounding-audit bankfix 12-05).
 */

const task = (over: Partial<OpenTask>): OpenTask => ({
  id: "t1", sectionIndex: 0, coversConceptIds: ["c1"], q: "Kérdés", required: [], bonus: [], minWords: 3, needsSentence: false,
  sample: "", mode: "written", ...over,
}) as OpenTask;
const ok = (answer: string, t: OpenTask) => evaluateOpenAnswer(answer, t).state === "ok";

// P7C Buszok task 43 (the rubric live on 12-02, before the 301-variant workaround).
const pairing = task({
  q: "Párosítsd a két közvetlen hatást (érszűkítés, gyorsul a szívverés) a hozzájuk tartozó későbbi következménnyel! Írd le mindkét párt.",
  required: [["érszűkítés"], ["érelmeszesedéshez", "érelmeszesedés"], ["szívverés"], ["vérnyomáshoz", "vérnyomás"], ["magas"]],
  minWords: 6,
  sample: "Az érszűkítés érelmeszesedéshez vezet. A gyorsuló szívverés magas vérnyomáshoz vezet.",
  requiredPhrases: [["érszűkítés érelmeszesedéshez", "érszűkítés érelmeszesedés"], ["szívverés magas vérnyomáshoz", "szívverés magas vérnyomás"]],
});

test("Buszok: a magyar párosítás helyes, más szórendű válasza teljes pont (az alakot a rubrika alternatívái adják)", () => {
  for (const answer of [
    "Az érszűkítés érelmeszesedéshez vezet, a gyorsuló szívverés pedig magas vérnyomáshoz.",
    "A gyorsuló szívverés a magas vérnyomáshoz vezet, az érszűkítés pedig az érelmeszesedéshez.",
    "Az érszűkítés vezet az érelmeszesedéshez, a szívverés gyorsulása pedig a magas vérnyomáshoz vezet.",
    "Érszűkítés: érelmeszesedés. Gyorsuló szívverés: magas vérnyomás.",
    "Érszűkítés – érelmeszesedés, gyorsuló szívverés – magas vérnyomás.",
    "Az érszűkítés miatt érelmeszesedés alakul ki, a gyors szívverés miatt magas lesz a vérnyomás.",
  ]) assert.ok(ok(answer, pairing), answer);
  assert.deepEqual(missingPhrases("A gyorsuló szívverés a magas vérnyomáshoz vezet, az érszűkítés pedig az érelmeszesedéshez.", pairing), []);
});

test("Buszok NEGATÍV: a felcserélt párosítás és a hiányos válasz nem kap teljes pontot", () => {
  for (const answer of [
    "Az érszűkítés magas vérnyomáshoz vezet. A gyorsuló szívverés érelmeszesedéshez vezet.",
    "Az érszűkítés pedig magas vérnyomáshoz vezet, a gyorsuló szívverés pedig érelmeszesedéshez.",
    "Érszűkítés: magas vérnyomás. Gyorsuló szívverés: érelmeszesedés.",
    "A szívverés okoz érelmeszesedést, az érszűkítés pedig magas vérnyomást.",
    "A gyorsuló szívverés érelmeszesedéshez, az érszűkítés pedig magas vérnyomáshoz vezet.",
    // no comma: the conjunction separates the two clauses
    "Az érszűkítés magas vérnyomáshoz vezet és a gyorsuló szívverés érelmeszesedéshez vezet.",
    "Az érszűkítés érelmeszesedéshez vezet, a gyorsuló szívverés pedig valami máshoz.",
    "Az érszűkítés érelmeszesedéshez vezet, ez nagyon veszélyes.",
  ]) assert.ok(!ok(answer, pairing), answer);
});

test("magyar: a rag hordozza a szerepet — a fordított szórend helyes, a fordított jelentés (más alak) nem", () => {
  const t = task({ q: "Mi történt a postással?", sample: "A kutya megharapta a postást.", requiredPhrases: [["kutya megharapta a postást"]] });
  assert.ok(ok("A kutya megharapta a postást.", t));
  assert.ok(ok("A postást a kutya megharapta.", t));
  assert.ok(!ok("A postás megharapta a kutyát.", t), "reversed meaning");
  assert.ok(!ok("A kutya megugatta a postást.", t), "wrong verb");
  assert.ok(!ok("A postást megharapta valaki.", t), "missing keyword");
  assert.ok(!ok("A kutya vagy a macska megharapta a postást.", t), "conjunction inside the window");
});

test("magyar: a darabok egy tagmondaton belül, tetszőleges sorrendben (víz felfelé / cukor lefelé)", () => {
  const t = task({
    q: "Írd le, hogyan jut el a víz és a cukor a helyére a szárban!",
    sample: "A víz felfelé jut a gyökérből, a cukor lefelé áramlik a levelekből.",
    requiredPhrases: [["víz felfelé"], ["cukor lefelé"]],
  });
  assert.ok(ok("A víz a gyökérből felfelé jut, a cukor a levelekből lefelé áramlik.", t));
  assert.ok(!ok("A víz lefelé jut, a cukor felfelé áramlik.", t), "swapped directions");
  assert.ok(!ok("A víz jut a gyökérből, a cukor lefelé áramlik.", t), "missing direction");
  const water = task({ q: "Merre jut a víz a szárban?", sample: "A víz felfelé jut.", requiredPhrases: [["víz felfelé"]] });
  assert.ok(ok("A víz a gyökérből felfelé jut.", water));
  assert.ok(!ok("A víz a gyökérből a levelekbe jut ahol a cukor felfelé halad.", water), "window wider than phrase + slack");
});

test("magyar NEGATÍV: a ragtalan (alanyi / állítmányi) darabok sorrendje szerepet hordoz, a tagadás a mondat jelentése", () => {
  const raw = task({ q: "Mire használjuk a búzát?", sample: "A búza a kenyér alapanyaga.", requiredPhrases: [["búza a kenyér"]] });
  assert.ok(ok("A búza a kenyér alapanyaga.", raw));
  assert.ok(!ok("A kenyér a búza alapanyaga.", raw), "reversed possessor (both unmarked)");
  const parity = task({ q: "Páros vagy páratlan egy páros és egy páratlan szám összege?", sample: "Egy páros és egy páratlan szám összege páratlan.", requiredPhrases: [["összege páratlan"]] });
  assert.ok(!ok("Egy páros és a páratlan szám összege páros.", parity), "predicate missing, attributive reading only");
  const negated = task({ q: "Mondd ki a „Péter nem sportol.” állító párját!", sample: "Az állító párja: Péter sportol.", requiredPhrases: [["Péter sportol"]] });
  assert.ok(!ok("Az állító párja: Péter nem sportol.", negated), "negation inside the window");
  const fix = task({ q: "Javítsd ki a mondatot: „A gazda hazaérve a kapát a szegre akasztja.”", sample: "A gazda nem akasztja szegre a kapát, hanem leteszi a kapát.", requiredPhrases: [["leteszi a kapát"]] });
  assert.ok(ok("A kapát a gazda leteszi, a tarisznyáját pedig szegre akasztja.", fix));
  assert.ok(!ok("A gazda nem a kapát leteszi: a tarisznyáját akasztja szegre.", fix), "negated chunk");
});

test("magyar: a túl távoli együttes előfordulás egy hosszú tagmondatban nem találat", () => {
  const t = task({ q: "Mire van szükség?", sample: "A növénynek fényre van szüksége.", requiredPhrases: [["fényre van szüksége"]] });
  assert.ok(ok("Fényre a növénynek van szüksége.", t));
  assert.ok(!ok("Szüksége van a növénynek a gyökérzet fejlődéséhez sok vízre meg tápanyagra és a levelek számára fényre.", t));
});

test("kötött darabok: a szám, a betűjel, a tagadás és a műveleti jel sorrendje jelentést hordoz", () => {
  const route = task({ q: "Honnan hová vezet az út?", sample: "Az út A pontból B pontba vezet.", requiredPhrases: [["a pontból b pontba"]] });
  assert.ok(ok("B pontba vezet az út A pontból.", route));
  assert.ok(!ok("Az út B pontból A pontba vezet.", route), "reversed direction");
  const frac = task({ q: "Mennyi a számláló és a nevező?", sample: "A nevező 8, a számláló 3.", requiredPhrases: [["nevező 8"], ["számláló 3"]] });
  assert.ok(!ok("A számláló 8 a nevező 3.", frac), "swapped numbers");
  const twoDigit = task({ q: "Mennyi a számláló és a nevező?", sample: "A nevező 12, a számláló 5.", requiredPhrases: [["nevező 12"]] });
  assert.ok(!ok("A számláló 12 a nevező 5.", twoDigit), "a number keeps the phrase strict");
  assert.ok(!ok("A nevező 5 a számláló 12.", twoDigit), "a number keeps the phrase strict (order kept)");
  const neg = task({ q: "Melyik telepítőt kell letölteni?", sample: "A User Installert kell letölteni, nem a System Installert.", requiredPhrases: [["nem a System"]] });
  assert.ok(!ok("Nem a User Installert, hanem a System Installert kell letölteni.", neg), "negation moved");
  const ops = task({ q: "Milyen sorba kerül a képeimmel szó?", sample: "A szó szótő + jel + jel + rag.", requiredPhrases: [["jel + jel + rag"]] });
  assert.ok(!ok("A szó rag + jel + jel szótő.", ops));
});

test("ha a kérdés sorrendet kér, a kifejezés szigorú marad", () => {
  const t = task({ q: "Írd le sorrendben a garat három szakaszát fentről lefelé!", sample: "Sorrendben: orrgarat szájgarat gégegarat.", requiredPhrases: [["orrgarat szájgarat gégegarat"]] });
  assert.ok(ok("A sorrend: orrgarat szájgarat gégegarat.", t));
  assert.ok(!ok("A sorrend: gégegarat szájgarat orrgarat.", t));
});

test("idegen nyelvű kifejezés: a szórend maga a tananyag — szigorú marad", () => {
  const t = task({ q: "Fordítsd angolra: A kutya megharapta a postást.", sample: "The dog bit the postman.", requiredPhrases: [["the dog bit the postman"]] });
  assert.ok(ok("The dog bit the postman.", t));
  assert.ok(!ok("The postman bit the dog.", t));
  const q = task({ q: "Fordítsd angolra egy fiúról: Ő a barátom.", sample: "He is my friend.", requiredPhrases: [["he is my friend"]] });
  assert.ok(!ok("Is he my friend?", q));
  const adv = task({ q: "Javítsd ki a hibás mondatot: She plays sometimes tennis.", sample: "She sometimes plays tennis.", requiredPhrases: [["she sometimes plays tennis"]] });
  assert.ok(!ok("She plays sometimes tennis.", adv));
  const cafe = task({ q: "Mondd el a mondatot!", sample: "Le café est chaud.", requiredPhrases: [["le café est chaud"]] });
  assert.ok(!ok("Chaud est le café.", cafe), "a foreign function word keeps an accented phrase strict");
  const de = task({ q: "Mondd el a mondatot!", sample: "Ich möchte heute schwimmen.", requiredPhrases: [["ich möchte heute schwimmen"]] });
  assert.ok(!ok("Schwimmen ich möchte heute.", de), "a foreign phrase never takes the Hungarian order-free path (-en looks case-marked)");
  const fr = task({ q: "Mondd el franciául a dátumot!", sample: "Le sept octobre.", requiredPhrases: [["le sept octobre"]] });
  assert.ok(!ok("Octobre sept le.", fr));
});

// Grounding-audit bankfix 12-05 (lesson ba8669b2): inflected proper noun with final-vowel lengthening.
test("ragozott tulajdonnév: Gíza → Gízához teljes pont (véghangzó-nyúlás), a más tő nem", () => {
  const t = task({
    q: "Magyarázd el, mi volt a piramis rendeltetése, és nevezd meg a hozzá kapcsolódó helyet!",
    required: [["temetkezési hely", "sírja"], ["Gíza", "gízai"]], bonus: [["fáraó", "fáraók"], ["piramis", "piramisok"]], minWords: 7, needsSentence: true,
    sample: "A piramis a fáraó temetkezési helye, vagyis sírja volt, és Gízához kapcsolódik.",
  });
  assert.equal(evaluateOpenAnswer(t.sample, t).score, 1);
  assert.ok(ok("A piramis a fáraó sírja volt, és Gízát a piramisok városaként ismerjük.", t));
  assert.ok(!ok("A piramis a fáraó sírja volt, és Gázához kapcsolódik.", t), "different stem vowel");
  assert.ok(!ok("A piramis a fáraó sírja volt, és Gízá a helye.", t), "lengthening only before a suffix");
  const kor = task({ q: "Mi okozta?", required: [["kór"]], minWords: 3, sample: "Egy kór okozta a bajt." });
  assert.ok(!ok("Egy régi kor okozta a bajt.", kor), "kór ≠ kor stays (accented answer)");
});

test("paritás: a HTML-lecke pontozója (ee_evaluate) a véghangzó-nyúlásban azonos a közös pontozóval", () => {
  const begin = LESSON_HTML_SPEC_V74.indexOf("function ee_norm(s)");
  const end = LESSON_HTML_SPEC_V74.indexOf("```", begin);
  const context: Record<string, unknown> = {};
  runInNewContext(LESSON_HTML_SPEC_V74.slice(begin, end), context, { timeout: 1000 });
  const score = context.ee_evaluate as typeof evaluateOpenAnswer;
  const t = task({ required: [["Gíza"]], minWords: 2, sample: "Gízához kapcsolódik." });
  for (const answer of ["Gízához kapcsolódik.", "Gízát ismerem.", "Gázához kapcsolódik.", "Gízá a helye.", "Egy régi kor okozta."]) {
    assert.equal(score(answer, t).score, evaluateOpenAnswer(answer, t).score, answer);
  }
  assert.equal(score("Gízához kapcsolódik.", t).score, 1);
});

// Grounding-audit bankfix 12-05: inflected unit after the result (t-783b65bf…, t-4283679d…).
test("ragozott mértékegység: 360 napot, 365 napos, 150 ezer évvel teljes pont", () => {
  const months = task({
    q: "Számold ki a tanult lépések szerint, hány napos az egyiptomi napév 12 darab, egyenként 30 napos hónappal és 5 ünnepnappal! Írd le a hónapok összegét, majd a teljes napév hosszát!",
    required: [["hónapok", "hónapokat"], ["ünnepnap", "ünnepnapot"], ["napév", "napévet"]], bonus: [["365 napos"], ["12 hónap"]], minWords: 12, needsSentence: true,
    sample: "A hónapok összesen 12 × 30 = 360 napot adnak. Ehhez hozzáadom az 5 ünnepnapot: 360 + 5 = 365 nap. Tehát az egyiptomi napév 365 napos.",
    typedAnswers: [
      { form: "any", kind: "number", part: "A 12 harmincnapos hónap napjainak száma", unit: "nap", value: "360" },
      { form: "any", kind: "number", part: "A teljes napév hossza az ünnepnapokkal", unit: "nap", value: "365" },
    ],
  });
  assert.equal(evaluateOpenAnswer(months.sample, months).score, 1);
  const total = task({
    q: "Számold ki az egyiptomi napév hosszát!",
    required: [["12", "darab"], ["30", "napos", "nap"], ["5", "ünnepnapot", "ünnepnap"], ["365", "napos", "nap"]], minWords: 12, needsSentence: true,
    sample: "A 12 darab, egyenként 30 napos hónap 360 napot ad, ehhez hozzáadjuk az 5 ünnepnapot, így az egyiptomi napév 365 napos.",
    typedAnswers: [
      { form: "any", kind: "number", part: "A 12 hónap napjainak összege", unit: "nap", value: "360" },
      { form: "any", kind: "number", part: "A teljes napév", unit: "nap", value: "365" },
    ],
  });
  assert.equal(evaluateOpenAnswer(total.sample, total).score, 1);
  const calendar = (sum: string) => ok("12 × 30 = 360 napot ad. 360 + 5 = " + sum + ". A napév 365 napos.", total);
  assert.ok(calendar("365 napot"));
  assert.ok(!calendar("366 napot"));
  assert.ok(!calendar("+366 napot"));
  assert.ok(calendar("+365 napot"));
  assert.ok(!calendar("365 napszak"));
  assert.ok(!calendar("366 nap"));

  const age = task({
    q: "Mennyivel régebbi Samu maradványa (350 ezer éves) a Homo sapiens kialakulásánál (200 ezer éve)?",
    minWords: 5, sample: "A különbség 350 − 200 = 150 ezer év.",
    typedAnswers: [{ form: "any", kind: "number", part: "A két életkor különbsége", unit: "ezer év", value: "150" }],
  });
  assert.ok(!ok("350 − 200 = 151 ezer évet, tehát Samu 150 ezer évvel régebbi.", age));
  assert.ok(!ok("350 − 200 = 150 ezer évszak, tehát Samu 150 ezer évvel régebbi.", age));
  assert.ok(ok("Samu maradványa 350 − 200 = 150 ezer évvel régebbi a Homo sapiensnél.", age));
});

test("ragozott mértékegység NEGATÍV: hibás érték, a mértékegységgel kezdődő más szó és a rövidítés nem fogadható el", () => {
  const t = task({
    q: "Hány nap?", minWords: 3, sample: "12 × 30 = 360 nap.",
    typedAnswers: [{ form: "any", kind: "number", part: "a", unit: "nap", value: "360" }],
  });
  assert.ok(ok("12 × 30 = 360 napot ad.", t));
  assert.ok(!ok("12 × 30 = 361 napot ad.", t), "wrong value");
  assert.ok(!ok("Ez 360 napszak lesz.", t), "napszak is not nap");
  assert.ok(!ok("Ez 360 naptár lesz.", t), "naptár is not nap");
  assert.ok(!ok("Ez 360 napi adag lesz.", t), "napi is not nap");
  const m = task({ q: "Milyen hosszú?", minWords: 3, sample: "A szakasz 5 m hosszú.", typedAnswers: [{ form: "any", kind: "number", part: "a", unit: "m", value: "5" }] });
  assert.ok(!ok("A szakasz 5 mm hosszú.", m));
  assert.ok(!ok("A szakasz 5 met hosszú.", m), "abbreviation unit takes no suffix");
});

test("Ismétlődő darabok a válaszablakban: csak a közeli, teljes átrendezés érvényes", () => {
  // A „követ” lehet ige is. A teljesítménypróba egyértelmű helyragot használ.
  const rubric = { requiredPhrases: [["kútból kútból kútból kútból merít"]] };
  const prefix = "kútból ".repeat(490) + "ide oda ide oda ";
  const matches = (tail: string) => missingPhrases(prefix + tail, rubric).length === 0;
  // A VM megszakíthatja a szinkron keresést is, ha ismét a pozíciók összes kombinációját járná be.
  runInNewContext(`
    assert.equal(matches("merít"), false);
    assert.equal(matches("merít kútból kútból kútból"), false);
    assert.equal(matches("merít kútból kútból kútból kútból"), true);
  `, { assert, matches }, { timeout: 1000 });
});

for (const [phrase, sample, wrong] of [
  ["oxigén a víz", "Az oxigén a víz alkotóeleme.", "A víz az oxigén alkotóeleme."],
  ["szeretet a béke", "A szeretet a béke alapja.", "A béke a szeretet alapja."],
  ["Péter sportol", "Péter gyakran sportol.", "Péter sosem sportol."],
]) test("Kötött jelentés: " + wrong, () => {
  const t = task({ sample, requiredPhrases: [[phrase]] });
  assert.ok(ok(sample, t));
  assert.ok(!ok(wrong, t));
});

test("A min egységjel nem a mint kötőszó", () => {
  const t = task({ sample: "Az eredmény 5 min.", typedAnswers: [{ form: "any", kind: "number", part: "a", unit: "min", value: "5" }] });
  assert.ok(ok("Az eredmény 5 min.", t));
  assert.ok(!ok("Az eredmény 5 mint az előző feladatban.", t));
});

for (const join of ["vagy", "és", "illetve", ""]) {
  test("A jelzők az eredeti testrészhez tartoznak " + join, () => {
    const phrase = "bal kézben " + join + " jobb lábban";
    const t = task({ sample: "A " + phrase + " érezhető.", requiredPhrases: [[phrase]] });
    assert.ok(ok("A " + phrase + " érezhető.", t));
    assert.ok(!ok("A bal lábban " + join + " jobb kézben érezhető.", t));
  });
}
