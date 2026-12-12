import test from "node:test";
import assert from "node:assert/strict";
import { forbiddenTextHits, scrubSourceReferences } from "../server/studio/gates/release-gate";
import { syncAnswerKeyArchive } from "../server/studio/single-run/engine";
import { readFileSync } from "node:fs";

/* docs/specs/2026-12-11-kiadas-forrasutalas-2.md (KIADAS-FORRASUTALAS-2): a #875 utáni rések — a gyártás nem áll meg. */

const one = (text: string) => (scrubSourceReferences({ t: [{ text }] }).lesson as { t: { text: string }[] }).t[0].text;
const gateOk = (text: string) => forbiddenTextHits({ text }).filter((h) => h.pattern === "source-file" || h.pattern === "raw-url").length === 0;

test("R1: nagybetűs „Feltöltött Anyag” is tisztul, a nagybetű megmarad, és a kapun átmegy", () => {
  assert.equal(one("A Feltöltött Anyag szerint a nap süt."), "A Tananyag szerint a nap süt.");
  assert.equal(one("Nézd meg a feltöltött Fájlt!"), "Nézd meg a tananyagot!");
  assert.equal(one("Lásd: A FELTÖLTÖTT ANYAGBAN."), "Lásd: A Tananyagban.");
  for (const t of ["A Feltöltött Anyag szerint a nap süt.", "Lásd: A FELTÖLTÖTT ANYAGBAN."]) assert.ok(gateOk(one(t)), t);
});

test("R2: kód-, csúcsos- és markdown-link URL, csillag az URL-ben — mind kimarad, a link szövege marad", () => {
  assert.equal(one("Lásd `https://example.org/a` itt."), "Lásd itt.");
  assert.equal(one("Lásd <https://example.org/a> itt."), "Lásd itt.");
  assert.equal(one("Lásd a [térképet](https://example.org/terkep) itt."), "Lásd a térképet itt.");
  assert.equal(one("Lásd https://example.org/a*b itt."), "Lásd itt.");
  assert.equal(one("Nézd: **https://example.org/x** most."), "Nézd: most.");
  for (const t of ["Lásd `https://example.org/a` itt.", "Lásd <https://example.org/a> itt.", "Lásd https://example.org/a*b itt."]) assert.ok(gateOk(one(t)), t);
});

test("R3+R4: az idézet (beágyazott / vegyes idézőjellel is) érintetlen, és az idézeten belüli fordulat nem állítja meg a kaput", () => {
  const nested = "Petőfi írja: „Azt mondják, \"a forrás szerint\" — és a forrás szerint fut a patak.” Ez szép.";
  assert.equal(one(nested), nested);
  assert.ok(gateOk(nested), "idézeten belüli fordulat nem kapu-hiba");
  const quoted = "A vers: „a forrás szerint fut a patak” — ez szép.";
  assert.ok(gateOk(quoted));
  assert.ok(!gateOk("A vers: „lásd https://example.org/x”."), "URL idézetben is hiba");
  assert.ok(forbiddenTextHits({ text: "A „PDF” szó." }).some((h) => h.pattern === "source-file"), "PDF idézetben is hiba");
  assert.ok(!gateOk("Ez a forrás szerint igaz."), "idézeten kívül továbbra is hiba");
});

test("R4b (review #884): külön magyar és angol idézet közti szöveg nem idézet — a forrásutalás tisztul / kapu-hiba", () => {
  const two = "Az első cím: „Alma”. A forrás szerint ez igaz. A második cím: “Körte”.";
  assert.equal(one(two), "Az első cím: „Alma”. Ez igaz. A második cím: “Körte”.");
  assert.ok(!gateOk(two), "idézeteken kívüli forrásutalás kapu-hiba");
  const inner = "Írja: „Azt mondják, “a forrás szerint” fut.” Ez szép.";
  assert.equal(one(inner), inner);
  assert.ok(gateOk(inner));
});

test("R5: mondatkezdő fordulat után gondolatjel / kiemelés — a következő szó nagybetűs", () => {
  assert.equal(one("A forrás szerint — **fontos** a víz."), "**Fontos** a víz.");
  assert.equal(one("Igaz. A forrás szerint – a kacsa úszik."), "Igaz. A kacsa úszik.");
  assert.equal(one("A forrás szerint *kicsi* a hangya."), "*Kicsi* a hangya.");
});

test("R6: ha csak írásjel maradna, az eredeti marad (a kapu jelez)", () => {
  assert.equal(one("https://example.org/x."), "https://example.org/x.");
  assert.equal(one("A forrás szerint!"), "A forrás szerint!");
});

test("R7: a tisztított feladatkérdés az archívumban is a végleges szöveg (azonosító szerint)", () => {
  const archive = [{ id: "t1", modelId: "m1", sectionIndex: 0, q: "Mit mond a feltöltött anyag a nyúlról?", sample: "A forrás szerint gyors." }, { id: "t2", sectionIndex: 1, q: "Változatlan?" }];
  const tasks = [{ id: "t1", sectionIndex: 0, q: "Mit mond a tananyag a nyúlról?", sample: "Gyors." }, { id: "t2", sectionIndex: 1, q: "Változatlan?" }];
  const out = syncAnswerKeyArchive(archive, tasks);
  assert.equal(out[0].q, "Mit mond a tananyag a nyúlról?");
  assert.equal(out[0].sample, "Gyors.");
  assert.equal(out[0].modelId, "m1");
  assert.deepEqual(out[1], archive[1]);
  const engine = readFileSync(new URL("../server/studio/single-run/engine.ts", import.meta.url), "utf8");
  assert.match(engine, /answerKeyArchive: syncAnswerKeyArchive\(/);
});

test("R8: előkészített hangú (en-GB) szószedet nem tisztul — a hang a gyártott szöveghez készült", () => {
  const lesson = { experience: { language: "en-GB", glossary: [{ word: "fox", example: "The fox, see https://example.org/fox." }] }, text: "Lásd https://example.org/x itt." };
  const { lesson: out } = scrubSourceReferences(lesson);
  assert.equal(out.experience.glossary[0].example, "The fox, see https://example.org/fox.");
  assert.equal(out.text, "Lásd itt.");
  const hu = { experience: { language: "hu", glossary: [{ word: "róka", example: "A róka, lásd https://example.org/r." }] } };
  assert.equal(scrubSourceReferences(hu).lesson.experience.glossary[0].example, "A róka, lásd.");
});

test("Review #884 (2. kör): link-cél zárójellel / címmel, kiemelés URL körül, beágyazott és több soros idézet", () => {
  assert.equal(one("Lásd [térkép](https://example.org/a_(b)) itt."), "Lásd térkép itt.");
  assert.equal(one('Lásd [térkép](https://example.org/map "Térkép cím") itt.'), "Lásd térkép itt.");
  assert.equal(one("Ez **fontos https://example.org/x** szöveg."), "Ez **fontos** szöveg.");
  const nested = "Ő írta: „Mondta: „a forrás szerint” így, és »a forrás szerint« úgy”.";
  assert.equal(one(nested), nested);
  assert.ok(gateOk(nested));
  const multi = 'Idézet: "első sor\na forrás szerint második sor" vége.';
  assert.equal(one(multi), multi);
  assert.ok(gateOk(multi));
});

test("Review #884 (3. kör): az idézeten belüli Markdown-link érintetlen — a kapu a benne lévő URL-t elutasítja", () => {
  const q = "Az idézet: „Lásd a [térképet](https://example.org/map) itt.”";
  assert.equal(one(q), q, "az idézet szövege nem változhat");
  assert.ok(!gateOk(one(q)), "az idézeten belüli URL kapu-hiba marad (raw-url)");
  // az idézeten KÍVÜLI link továbbra is csak a címkéjére tisztul, az idézet mellette érintetlen
  assert.equal(one("Lásd [térkép](https://example.org/a) és „idézet [x](https://example.org/b)”."),
    "Lásd térkép és „idézet [x](https://example.org/b)”.");
});

test("Review #884 (2. kör): az archívum kulcsa szekció + azonosító, a pontozási mezők és a törölt minta szinkronban", () => {
  const archive = [
    { id: "t1", sectionIndex: 0, q: "Régi A?", sample: "régi", required: [["a"]], bonus: [["b"]] },
    { id: "t1", sectionIndex: 1, q: "Régi B?", sample: "régi B", required: [["c"]] },
  ];
  const tasks = [
    { id: "t1", sectionIndex: 0, q: "A?", required: [["x"]], bonus: [], minWords: 3 },
    { id: "t1", sectionIndex: 1, q: "B?", sample: "B minta", required: [["c"]] },
  ];
  const out = syncAnswerKeyArchive(archive, tasks) as Array<Record<string, unknown>>;
  assert.equal(out[0].q, "A?");
  assert.equal("sample" in out[0], false);
  assert.deepEqual(out[0].required, [["x"]]);
  assert.deepEqual(out[0].bonus, []);
  assert.equal(out[1].q, "B?");
  assert.equal(out[1].sample, "B minta");
});
