import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classifyTeachingSource, fetchedTeachingSources } from "../server/studio/web-teaching-review";
import { decideWebResearchGatherResult, webResearchGatherParts } from "../server/studio/web-research-agent";
import { webSourcesToOneStepFiles, webStudioInstructions } from "../server/studio/web-studio-handoff";
import { usableSource } from "../server/studio/web-gather-gpt";

/* docs/specs/2026-12-10-web-tananyag-valodi.md (WEB-TANANYAG-VALODI): a webes gyártás a témát tanítja, nem a tantervet, a
 * katalógust vagy a keresést. A mért két „forrás” (élő DB, 12-10) szövegét rövidítve, de szerkezetében hűen használjuk. */

const LINK_LIST = [
  "BEJELENTKEZÉS / REGISZTRÁCIÓ", "", "KÖZÉRDEKŰ ADATOKPÁLYÁZATOKHIRDETMÉNYEKSAJTÓSZOBAÁLLÁSHIRDETÉSEKKAPCSOLAT", "",
  "Kerettanterv a gimnáziumok 9–12. évfolyama számára", "", "(A tantárgy nevére kattintva a kerettanterv letölthető Word-dokumentumként.)", "",
  ...["Magyar nyelv és irodalom 9–12. évfolyam", "Matematika 9–12. évfolyam", "Történelem 9–12. évfolyam", "Kémia 9–10. évfolyam",
    "Fizika 9–10. évfolyam", "Biológia 9–10. évfolyam", "Földrajz 9–10. évfolyam", "Első idegen nyelv 9–12. évfolyam (angol, német)",
    "Digitális kultúra 9–11. évfolyam", "Testnevelés 9–12. évfolyam", "Mozgóképkultúra és médiaismeret 12. évfolyam"].flatMap((l) => [l, ""]),
].join("\n");
const CATALOG = [
  "Tankönyvek és segédletek", "Tankönyvek és segédletek online katalógusa | 2026 – 2027", "Tankönyvek Mérési minták Hírek",
  "Kémia Tankönyv 9-10. I. kötet", "Nat 2020", "Letöltés NKP", "Tananyagfejlesztők", "Bárány Zsolt, Hotziné Pócsi Anikó, Marchis Valér",
  "Műfaj tankönyv", "Iskolatípus gimnázium, középiskola", "Évfolyam 9. évfolyam, 10. évfolyam", "Tantárgy kémia", "Tankönyvjegyzék",
  "Tankönyvjegyzéken szerepel.", "Kiadói kód OH-KEM910TB/I",
  "Az Oktatási Hivatal által kiadott, tankönyvjegyzéken szereplő tankönyv, amely a Nat 2020 előírásai szerint készült a gimnáziumok számára.",
].join("\n");
const CURRICULUM = Array.from({ length: 6 }, (_, i) => [
  `Témakör: Az anyagok szerkezete ${i + 1}.`, "Javasolt óraszám: 8 óra",
  "Tanulási eredmények: A témakör tanulása hozzájárul ahhoz, hogy a tanuló a nevelési-oktatási szakasz végére ismerje az atom felépítését, és a tanuló értse az elemek periódusos rendszerének felépítését.",
  "Fejlesztési feladatok és ismeretek: a tanuló megismeri a kémiai kötések típusait, a tanuló alkalmazza a fogalmakat egyszerű példákon, a tanuló fejleszti a modellalkotás képességét a kerettanterv szerint.",
].join("\n")).join("\n\n");
const CHAPTER = [
  "Az ionos kötés",
  "Ha egy fém és egy nemfém atomja találkozik, a fématom könnyen leadja a legkülső héján lévő elektronjait, a nemfém atomja pedig felveszi őket.",
  "Így pozitív töltésű kation és negatív töltésű anion keletkezik, amelyeket az elektrosztatikus vonzás tart össze: ezt nevezzük ionos kötésnek.",
  "Például a nátrium-klorid képződésekor a nátriumatom egy elektront ad át a klóratomnak, így nátriumion (Na+) és kloridion (Cl−) jön létre.",
  "Az ionos vegyületek szilárd halmazállapotban ionrácsot alkotnak, olvadáspontjuk magas, olvadékuk és vizes oldatuk vezeti az elektromos áramot.",
  "Feladat: Írd fel a magnézium-oxid képződésének egyenletét, és add meg, hány elektront ad le egy magnéziumatom!",
].join("\n");
const WORKSHEET = Array.from({ length: 8 }, (_, i) => `${i + 1}. feladat: Számítsd ki, hány gramm nátrium-hidroxid van ${100 + i * 50} gramm ${5 + i}%-os oldatban, és írd le a számolás lépéseit!`).join("\n");

const src = (url: string, title: string, text: string) => ({ url, title, text });

test("R1: a mért linklista, a tankönyvkatalógus és a kerettanterv nem tananyag; a tankönyvfejezet és a feladatsor igen", () => {
  assert.equal(classifyTeachingSource(src("https://www.oktatas.hu/kozneveles/kerettantervek/2020_nat/kerettanterv_gimn_9_12_evf", "Oktatási Hivatal", LINK_LIST)).kind, "meta");
  assert.equal(classifyTeachingSource(src("https://www.tankonyvkatalogus.hu/tankonyv/OH-KEM910TB_I", "Kémia Tankönyv 9-10. I. kötet - Tankönyvkatalógus", CATALOG)).kind, "meta");
  assert.equal(classifyTeachingSource(src("https://example.hu/kerettanterv-kemia.pdf", "Kerettanterv kémia", CURRICULUM)).kind, "meta");
  assert.equal(classifyTeachingSource(src("https://nkp.hu/tankonyv/kemia_9/lecke_02_011", "Az ionos kötés", CHAPTER)).kind, "content");
  assert.equal(classifyTeachingSource(src("https://example.hu/oldatok.pdf", "Oldatok feladatlap", WORKSHEET)).kind, "content");
  assert.match(classifyTeachingSource(src("https://www.tankonyvkatalogus.hu/x", "Katalógus", CATALOG)).reason, /katalógus/);
  assert.match(classifyTeachingSource(src("https://example.hu/kt.pdf", "Kerettanterv", CURRICULUM)).reason, /tanterv/);
});

test("R1: a csak képből / szkennelt PDF-ből álló forrás nem esik ki a rövid szöveg miatt (W1b)", () => {
  const image = { mime: "image/jpeg", dataUrl: "data:image/jpeg;base64,AAAA", bytes: 3 };
  assert.equal(classifyTeachingSource({ ...src("https://example.hu/abra.jpg", "Ábra", "kép"), images: [image] } as never).kind, "content");
});

test("R2: a provider-eredményből csak tanítható oldal lesz forrás; a meta oldal kimarad", () => {
  const block = (url: string, title: string, data: string) => ({ type: "web_fetch_tool_result", content: { type: "web_fetch_result", url, content: { title, source: { type: "text", data } } } });
  const got = fetchedTeachingSources([block("https://www.oktatas.hu/kt", "Oktatási Hivatal", LINK_LIST), block("https://nkp.hu/kemia/ion", "Az ionos kötés", CHAPTER)]);
  assert.deepEqual(got.map((s) => s.url), ["https://nkp.hu/kemia/ion"]);
});

test("R2: ha csak tanterv / katalógus jött le, célzott újrakérés a tényleges tananyagért, a keret után érthető hiba", () => {
  const retry = decideWebResearchGatherResult({ stopReason: "end_turn", fullContent: "", repairAttempts: 0, fetchedCount: 0, metaCount: 2 });
  assert.equal(retry.type, "retry");
  if (retry.type === "retry") {
    assert.match(retry.instruction, /tanterv|katalógus/);
    assert.match(retry.instruction, /magyarázat/);
  }
  const fail = decideWebResearchGatherResult({ stopReason: "end_turn", fullContent: "", repairAttempts: 2, fetchedCount: 0, metaCount: 2 });
  assert.equal(fail.type, "error");
  if (fail.type === "error") assert.match(fail.message, /tanítható/);
});

test("R2: a GPT-út és a Studio-átadás sem ad tovább meta oldalt", () => {
  assert.equal(usableSource({ url: "https://www.tankonyvkatalogus.hu/x", title: "Katalógus", text: CATALOG } as never), undefined);
  assert.ok(usableSource({ url: "https://nkp.hu/kemia/ion", title: "Az ionos kötés", text: CHAPTER } as never));
  const handed = webSourcesToOneStepFiles([src("https://www.oktatas.hu/kt", "Oktatási Hivatal", LINK_LIST), src("https://nkp.hu/kemia/ion", "Az ionos kötés", CHAPTER)]);
  assert.deepEqual(handed.sources.map((s) => s.url), ["https://nkp.hu/kemia/ion"]);
  assert.equal(handed.files.length, 1);
});

test("R3: a gyűjtő a téma tananyagát keresi; a tanterv csak a témakör azonosítására szolgál; nem narrál", () => {
  const { fixed } = webResearchGatherParts(9, "Kémiai kötések");
  assert.doesNotMatch(fixed, /tantervi, tankönyvi vagy NAT/);
  assert.match(fixed, /magyarázat/);
  assert.match(fixed, /tanterv[^.]*(csak|nem forrás)/i);
  assert.match(fixed, /beszámolót|narrál/i);
});

test("R4: a gyártási utasítás a témát tanítja, nem a keresést, a tantervet vagy a forrásokat", () => {
  const msg = "Keresd meg a NAT 2020 szerinti kilencedik osztályos kémia tananyagot, keresd meg az országos tanrendet. Alaposan keress.";
  const text = webStudioInstructions(msg);
  assert.ok(text.includes(msg));
  assert.match(text, /a keresés[^.]*elvégezte/i);
  assert.match(text, /ne[^.]*(tanterv|keresés|forrás|link)/i);
  assert.ok(text.length <= 4000);
});

test("R5: a gyűjtő modell szövege nem folyik a felhasználó tartalom-mezőjébe", () => {
  const runner = readFileSync(new URL("../server/studio/web-research-runner.ts", import.meta.url), "utf8");
  assert.doesNotMatch(runner, /type: "content_delta", content: text/);
});
