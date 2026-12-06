import { test } from "node:test";
import assert from "node:assert/strict";
import { withCurriculum } from "../server/curriculum/index";
import { natBandSubject, storedSubjectKey, STORED_SUBJECT_EXCEPTIONS } from "../server/curriculum/stored-subject";

// KARTYA-TARGY-FORRAS (docs/specs/2026-12-06-kartya-targy-forras.md): the card subject comes from the stored lesson subject
// (NAT grade bands), the title-based guess is only the fallback. Measured cases: live read-only export, 2026-12-06
// (D:/tmp/tantargy-adat/lista.md). Columns: category, id, title, classroom, stored lesson subject, live card subject today,
// proposed card subject (A: audit proposal; C, D: today's subject must stay).
type Row = [cat: "A" | "C" | "D", id: string, title: string, classroom: number, stored: string | null, now: string | null, proposed: string | null];
const ROWS: Row[] = [
  ["A", "2ae90d2b-ab77-401b-bd9e-65e2ed94b8a9", "🎵 Suno AI - Zenekészítés mesterséges intelligenciával", 0, null, "enek-zene", "informatika"],
  ["A", "aa3cf1e0-6815-4af4-a836-a4fd80b02161", "8.osztály  anyagforgalom jelentősége és az előbél felépítése", 8, "Biológia", "termeszetismeret", "biologia"],
  ["A", "96725668-9f7b-4c38-bc66-9a331db7076f", "8. osztály - Anyagforgalom és Légzés - Interaktív Tananyag", 8, "Biológia", "termeszetismeret", "biologia"],
  ["A", "8dbfb925-c7c3-4bf9-a56e-dfa3a51ebb2f", "8. osztály - Csokis Muffin Készítés - Kezdőknek", 8, "Technika és tervezés", "informatika", "technika"],
  ["A", "3b26ab36-9765-4ab5-9bd6-b6c0ef0fcad8", "Modern Authentikációs Rendszerek", 0, "Informatika", null, "informatika"],
  ["A", "dd99029c-8eae-4768-b3e3-2e3511d09537", "8. Osztály Az emberré válás folyamata és a történelem forrásai", 8, "Történelem", "tarsadalmi-ismeretek", "tortenelem"],
  ["A", "8d4635eb-6918-4871-b667-6bdc9f09a666", "8. Osztály Az ember testfelépítése és mozgása", 8, "Biológia", "termeszetismeret", "biologia"],
  ["A", "bfa1bf47-7cde-402e-a85d-12104648f223", "8. Osztály Green war novell", 8, "Angol nyelv", "magyar-irodalom", "angol"],
  ["A", "52cb0c2e-9ecf-4628-8316-a06348e3904c", "8. Osztály TESZT Az anyagforgalom jelentősége és az előbél felépítése", 8, "Biológia", "termeszetismeret", "biologia"],
  ["A", "71631735-1c78-4930-9e3c-2063c6019ad0", "Energia és energiaváltozások", 8, "Fizika", "termeszetismeret", "fizika"],
  ["A", "f5115531-526b-4cb3-b01b-5de1362bd08b", "Tömegkommunikáció", 9, "Magyar nyelv", "matematika", "magyar-nyelvtan"],
  ["A", "bee348a5-d628-4d26-97aa-0439ce4ce1e7", "A szavak szerkezete: szótő, képző, jel, rag", 6, "Magyar nyelv", "angol", "magyar-nyelvtan"],
  ["A", "60e07592-bb4c-49bd-918a-3eee596553ef", "A szavak szerkezete: szótő, képző, jel, rag", 6, "Magyar nyelv", "angol", "magyar-nyelvtan"],
  ["A", "3fea3693-19cd-4b7c-a9a6-46a493953f61", "Hangalak és jelentés, tréfás párbeszédek", 6, "Magyar nyelv", "angol", "magyar-nyelvtan"],
  ["A", "8962c306-066a-4ed5-9e7a-486a15e42fa4", "Szöveges feladatok – 9. osztályos tananyag", 9, "Matematika", "magyar-irodalom", "matematika"],
  ["A", "ccb19db5-c41e-4b85-ab6a-b95840513fd5", "Vizeink – a felszíni vizek", 4, "Környezetismeret", "matematika", "kornyezetismeret"],
  ["A", "a5d8456e-08e9-4812-b98f-9b9289d5cfdc", "Felszínformák: síkság, dombság, hegység", 4, "Környezetismeret", "matematika", "kornyezetismeret"],
  ["A", "d2020bcc-35ea-427a-97b5-4f4234619330", "A Nagy-Britannia és az Egyesült Királyság földrajza", 4, "földrajz", "foldrajz", "angol"],
  ["A", "eeb01b9e-bb27-4cfd-8481-d222168b3b1d", "A Naprendszer bolygói", 5, "Természetismeret", "foldrajz", "termeszetismeret"],
  ["C", "c6b4656c-c292-45ea-8471-39273802188b", "8. osztály - Bolyai Természettudományi Felkészítő", 8, "Természettudomány", "biologia", "biologia"],
  ["C", "2b4e9607-a548-4612-8c71-329ae09367cd", "5. osztályos kompetenciamérés felkészítő", 5, "Magyar nyelv, matematika, angol nyelv", "angol", "angol"],
  ["C", "430a770a-26dc-48f2-9b81-a68bed6656da", "5. Osztályos Komplex Kompetenciamérés Felkészítő", 5, "Kompetenciamérés-felkészítő (magyar, matematika, angol)", "matematika", "matematika"],
  ["C", "vkgBtZ7CbozDWwRVVQvGX", "A család és a nemzeti identitás - 8. osztály", 8, "Erkölcstan", "tarsadalmi-ismeretek", "tarsadalmi-ismeretek"],
  ["C", "a417e7b0-1b73-46f3-b4b5-dea724881ad4", "Dominik útja a pilótafülkéig: hogyan lesz valakiből repülőmérnök és pilóta", 4, "Pályaorientáció", "magyar-irodalom", "magyar-irodalom"],
  ["C", "a30eff97-6879-4f0c-a843-99dd1866c580", "Az időszámítás és az emberiség kezdetei", 7, "Történelem", "tortenelem", "tortenelem"],
  ["D", "b766e520-5176-4284-93ed-dd17336c421e", "Az Északi-középhegység", 4, "Földrajz", "kornyezetismeret", "kornyezetismeret"],
  ["D", "4fc1a3c8-b888-4358-8119-1194d1a0a2a0", "Dunántúli-középhegység", 4, "Földrajz", "kornyezetismeret", "kornyezetismeret"],
  ["D", "0d147ecd-5c5f-46e7-879f-7b74f843a136", "9. osztályos tananyag: Savak és savmaradékok", 9, "Kémia", "kemia", "kemia"],
  ["D", "8eca0ab6-571b-4562-a84d-3fc05dceb1e2", "8. Osztály Szabó Magda Abigél A regény", 8, null, "magyar-irodalom", "magyar-irodalom"],
  ["D", "695cc63c-5a15-4c05-a61c-0fe102e88b99", "26. Ismerj meg, fogadj el! - 4. osztály természetismeret", 4, "Természetismeret", "kornyezetismeret", "kornyezetismeret"],
  ["D", "e35a6b68-5db2-4dcd-8601-89e457564a07", "Hívatlan látogatók a kertben", 5, "Biológia", "termeszetismeret", "termeszetismeret"],
  ["D", "e75c3d52-2562-4f7a-b22d-6e432d20432e", "4. osztály - A légzés szervrendszere", 4, "Természetismeret", "kornyezetismeret", "kornyezetismeret"],
  ["D", "a0faec58-65a6-4a2a-892f-64b04fc28dfd", "A Föld kering a Nap körül", 4, "Természetismeret", "kornyezetismeret", "kornyezetismeret"],
  ["D", "3d7ac7c5-1d72-4ef7-bc81-f932f692bb03", "Fogalomjegyzék a feltöltött forrásokból", 4, "környezetismeret", "magyar-irodalom", "magyar-irodalom"],
  ["D", "76410445-f526-4453-9b5f-f230df351f4b", "A gyümölcsöskert és a szőlő", 5, "Biológia", "termeszetismeret", "termeszetismeret"],
];

/** The two measured A-list cards the stored lesson subject cannot fix (see the spec): no lesson / stored 4th-grade "földrajz". */
const A_EXPECTED_MISS: Record<string, string | null> = {
  "2ae90d2b-ab77-401b-bd9e-65e2ed94b8a9": "enek-zene", // HTML-only card, no stored lesson subject -> title fallback stays
  "d2020bcc-35ea-427a-97b5-4f4234619330": "kornyezetismeret", // stored "földrajz" at grade 4 -> NAT band (no geography in 1-4)
};

const resolved = ([, id, , classroom, stored, now]: Row) => storedSubjectKey({ id, classroom }, stored) ?? now;

test("A-list: at least 17 of the 19 wrong cards land in the proposed subject; the 2 misses are the documented ones", () => {
  const a = ROWS.filter((r) => r[0] === "A");
  assert.equal(a.length, 19);
  const misses = a.filter((r) => resolved(r) !== r[6]);
  assert.deepEqual(Object.fromEntries(misses.map((r) => [r[1], resolved(r)])), A_EXPECTED_MISS);
  assert.ok(a.length - misses.length >= 17);
});

test("D-list: the 10 correct cards keep today's subject although the stored lesson subject is inaccurate", () => {
  const d = ROWS.filter((r) => r[0] === "D");
  assert.equal(d.length, 10);
  for (const r of d) assert.equal(resolved(r), r[5], `${r[1]} ${r[2]}`);
});

test("C-list (owner decision pending): explicit exceptions, today's subject stays", () => {
  const c = ROWS.filter((r) => r[0] === "C");
  assert.equal(c.length, 6);
  for (const r of c) {
    assert.ok(STORED_SUBJECT_EXCEPTIONS.has(r[1]), r[1]);
    assert.equal(storedSubjectKey({ id: r[1], classroom: r[3] }, r[4]), null, r[1]);
    assert.equal(resolved(r), r[5]);
  }
  // 3d7ac7c5: stored "környezetismeret" is a production error (folk tale); no system path fixes a published lesson subject.
  assert.ok(STORED_SUBJECT_EXCEPTIONS.has("3d7ac7c5-1d72-4ef7-bc81-f932f692bb03"));
});

test("NAT grade bands: 1-4 environment studies, 5-6 integrated science, 0 and 7+ unchanged", () => {
  for (const k of ["termeszetismeret", "foldrajz", "biologia", "fizika", "kemia"] as const) {
    for (const g of [1, 2, 3, 4]) assert.equal(natBandSubject(k, g), "kornyezetismeret", `${k}/${g}`);
  }
  for (const k of ["biologia", "fizika", "kemia", "foldrajz", "kornyezetismeret"] as const) {
    for (const g of [5, 6]) assert.equal(natBandSubject(k, g), "termeszetismeret", `${k}/${g}`);
  }
  for (const g of [0, 7, 8, 9, 12]) {
    for (const k of ["biologia", "fizika", "kemia", "foldrajz", "termeszetismeret", "kornyezetismeret"] as const) assert.equal(natBandSubject(k, g), k);
  }
  assert.equal(natBandSubject("matematika", 4), "matematika");
  assert.equal(natBandSubject(null, 4), null);
  // Free text without a deterministic key ("Magyar nyelv és irodalom", "Erkölcstan") falls back to the title guess.
  assert.equal(storedSubjectKey({ id: "x", classroom: 7 }, "Magyar nyelv és irodalom"), null);
  assert.equal(storedSubjectKey({ id: "x", classroom: 8 }, "Erkölcstan"), null);
  assert.equal(storedSubjectKey({ id: "x", classroom: 8 }, null), null);
});

const card = (id: string) => {
  const r = ROWS.find((x) => x[1] === id)!;
  return { id: r[1], title: r[2], classroom: r[3], stored: r[4] };
};
const subjectsOf = (items: ReturnType<typeof card>[]) => async () => new Map(items.map((c) => [c.id, c.stored]));

test("withCurriculum: the stored lesson subject wins over the title guess, and the curriculum is re-matched in that subject", async () => {
  const cards = ["f5115531-526b-4cb3-b01b-5de1362bd08b", "bee348a5-d628-4d26-97aa-0439ce4ce1e7", "8962c306-066a-4ed5-9e7a-486a15e42fa4",
    "ccb19db5-c41e-4b85-ab6a-b95840513fd5"].map(card);
  const files = cards.map(({ id, title, classroom }) => ({ id, title, classroom }));
  const before = await withCurriculum(files);
  assert.deepEqual(before.map((f) => f.subject), ["matematika", "angol", "magyar-irodalom", "matematika"], "precondition: today's title guess");
  const after = await withCurriculum(files, undefined, subjectsOf(cards));
  assert.deepEqual(after.map((f) => f.subject), ["magyar-nyelvtan", "magyar-nyelvtan", "matematika", "kornyezetismeret"]);
  // The old curriculum label belonged to the wrong subject (e.g. "Angol 6. ... Unit 5", "Irodalom 9. ... Bevezetés").
  assert.ok(!/^Angol/.test(after[1].curriculum?.label ?? ""), after[1].curriculum?.label);
  assert.ok(!/^Irodalom/.test(after[2].curriculum?.label ?? ""), after[2].curriculum?.label);
  assert.ok(after.every((f) => !("lessonSubject" in f) && !("stored" in f)), "the API shape does not change");
});

test("withCurriculum: unchanged subject, exceptions and a failing subject loader give exactly today's output", async () => {
  const cards = ["b766e520-5176-4284-93ed-dd17336c421e", "e35a6b68-5db2-4dcd-8601-89e457564a07", "3d7ac7c5-1d72-4ef7-bc81-f932f692bb03",
    "c6b4656c-c292-45ea-8471-39273802188b", "0d147ecd-5c5f-46e7-879f-7b74f843a136"].map(card);
  const files = cards.map(({ id, title, classroom }) => ({ id, title, classroom }));
  const before = await withCurriculum(files);
  assert.deepEqual(await withCurriculum(files, undefined, subjectsOf(cards)), before);
  assert.deepEqual(await withCurriculum(files, undefined, async () => { throw new Error("db down"); }), before);
});
