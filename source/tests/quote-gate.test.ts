import test from "node:test";
import assert from "node:assert/strict";
import fixture from "./fixtures/irodalom-idezet-csaladi-kor.json";
import {
  applyQuoteRepair, attachedAuthenticText, AUTHENTIC_TEXT_MAX_CHARS, corpusTextsFor, corpusWorks, isLiteratureLesson, lessonStrings, normalizeQuoteText,
  distinctAuthenticTexts, introducedAsNotTheWork, parseQuoteRepair, QUOTE_MAX_CHARS, quoteGate, quoteGateMode, quoteGateNote, quoteRepairRequest, quoteRepairTargets, verseStructure,
} from "../server/studio/gates/quote-gate";
import { parseOneStepRequest } from "../server/studio/one-step";
import recordedWikisource from "./fixtures/wikisource-hu.json";
import { wikitextToPlain } from "../server/studio/gates/authentic-fetch";

/* IRODALOM-IDEZET-KAPU (docs/specs/2026-11-29-irodalom-idezet-kapu.md): a valódi rossz (f2266bb7 — a feltöltött forrás kitalált
   versszövegéből gyártva) és jó (3ceb55ca — az ELTE hiteles szövegéből) Családi kör lecke a korpusz hiteles szövegével. */

const bad = (fixture as { bad: { title: string; subject: string } }).bad;
const good = (fixture as { good: { title: string; subject: string } }).good;
const csaladiKor = () => corpusTextsFor(["Arany János: Családi kör"]);

test("korpusz: a Családi kör hiteles szövege 14 versszak, 110 sor, forrás-URL-lel", () => {
  const works = corpusWorks();
  const ck = works.find((w) => w.title === "Családi kör");
  assert.ok(ck, "a korpuszban van");
  assert.equal(ck!.author, "Arany János");
  assert.match(ck!.source ?? "", /^https:\/\/magyar-irodalom\.elte\.hu\//u);
  assert.deepEqual({ ...verseStructure(ck!.text)!, stanzaLines: undefined }, { stanzas: 14, lines: 110, stanzaLines: undefined });
  assert.match(ck!.text, /^Este van, este van: kiki nyúgalomba!/u);
});

test("korpusz-illesztés: a cím szóhatáron (lecke- vagy térképcím); más cím nem kap szöveget", () => {
  assert.equal(corpusTextsFor(["5. osztály - Arany János: Családi kör - Interaktív Tananyag"]).length, 1);
  assert.equal(corpusTextsFor([undefined, "Családi kör (5.)"]).length, 1);
  assert.equal(corpusTextsFor(["Családi körök a matematikában? Nem: Családi körte"]).length, 0);
  assert.equal(corpusTextsFor(["A téglalap területe"]).length, 0);
});

test("normalizálás: írásjel, szóköz, kisbetű egységes, az ékezet MARAD", () => {
  assert.equal(normalizeQuoteText("  Este van, este van:  kiki NYÚGALOMBA! "), "este van este van kiki nyúgalomba");
  assert.notEqual(normalizeQuoteText("nyúgalomba"), normalizeQuoteText("nyugalomba"));
  assert.equal(normalizeQuoteText("Gazdasszony <b>épen</b> — fejé"), "gazdasszony épen fejé");
  assert.equal(normalizeQuoteText("Õsz"), "ősz");
});

test("valódi ROSSZ lecke (f2266bb7): sok kitalált idézet és a „7 versszakból” szerkezeti hiba → bukik", () => {
  const v = quoteGate({ lesson: bad, authentic: csaladiKor() });
  assert.equal(v.ok, false);
  assert.ok(v.metrics.badUnique >= 20, `egyedi hibás idézet: ${v.metrics.badUnique}`);
  const quotes = v.badQuotes.map((b) => b.quote).join(" | ");
  assert.match(quotes, /ti legyetek \/ Meleg napfénye ősz fejemnek!/u, "kitalált versidézet a listában");
  assert.ok(v.structural.some((s) => /7 versszakból/u.test(s.claim) && /14 versszak/u.test(s.expected)), JSON.stringify(v.structural));
  assert.deepEqual(v.verse, { stanzas: 14, lines: 110 });
  assert.ok(v.problems.length > 0 && v.problems.length <= 50);
  assert.match(quoteGateNote(v), /idézet nem szerepel a mű hiteles szövegében/u);
});

test("valódi JÓ lecke (3ceb55ca): minden műidézet hiteles, szerkezeti hiba nincs → átmegy", () => {
  const v = quoteGate({ lesson: good, authentic: csaladiKor() });
  assert.deepEqual(v.badQuotes, [], JSON.stringify(v.badQuotes.slice(0, 5)));
  assert.deepEqual(v.structural, []);
  assert.equal(v.ok, true);
  assert.ok(v.metrics.verified >= 20, `hitelesen egyező idézet: ${v.metrics.verified}`);
});

test("tulajdonítás: tanulói / javítandó mondat, szerzőről szóló állítás és rossz válaszopció nem műidézet", () => {
  const lesson = { sections: [{ blocks: [
    { kind: "explain", text: "Egy tanuló ezt írja: „A cica lustán alszik a tűz mellett.” Mit csinál valójában?" },
    { kind: "explain", text: "Igaz vagy hamis: „Arany János 1851-ben született.”" },
    { kind: "quiz", question: "Melyik sor van a versben?", options: ["„S az asszonyok rokkolni, fonni ülnek”", "„Feketén bólingat az eperfa lombja”"], correctIndex: 1 },
  ] }], misconceptions: [{ text: "A vers szerint „őszi szél fúj a tornác ereszén” — valójában nem." }] };
  const v = quoteGate({ lesson, authentic: csaladiKor() });
  assert.equal(v.ok, true, JSON.stringify(v.badQuotes));
  assert.equal(v.metrics.verified, 1, "a helyes opció hiteles idézetként mérve");
  assert.ok(!lessonStrings(lesson).some((s) => s.path.startsWith("$.misconceptions")), "a tévhitek kimaradnak");
});

test("tulajdonított kitalált sor bukik; „/” és „…” mentén darabolt hiteles idézet és kitöltendő hely átmegy", () => {
  const ok = { sections: [{ blocks: [
    { kind: "explain", text: "A vers első két sora: „Este van, este van: kiki nyugalomba! / Feketén bólingat az eperfa lombja”." },
    { kind: "explain", text: "A 3. versszak így kezdődik: „Ölében a macska … Nagyot koppan akkor, azután elhallgat”" },
    { kind: "explain", text: "Egészítsd ki a sort: „Feketén ___ az eperfa lombja”" },
  ] }] };
  const okVerdict = quoteGate({ lesson: ok, authentic: csaladiKor() });
  assert.equal(okVerdict.ok, false, "az „Ölében a macska” darab nincs a versben — a többi darab átmegy");
  assert.deepEqual(okVerdict.badQuotes.map((b) => b.missing), [["ölében a macska"]]);
  const clean = { sections: [{ blocks: [ok.sections[0].blocks[0], ok.sections[0].blocks[2]] }] };
  assert.equal(quoteGate({ lesson: clean, authentic: csaladiKor() }).ok, true, JSON.stringify(quoteGate({ lesson: clean, authentic: csaladiKor() }).badQuotes));
  const invented = { sections: [{ blocks: [{ kind: "explain", text: "A vers 5. versszaka: „S az asszonyok rokkolni, fonni / Házunk előtt ülének össze”." }] }] };
  const v = quoteGate({ lesson: invented, authentic: csaladiKor() });
  assert.equal(v.ok, false);
  assert.equal(v.badQuotes.length, 1);
});

test("szerkezet: „7 versszakból”, „88 sorból”, „15. versszak” hibás; „8 soros”, „az első két versszakból” rendben", () => {
  const lesson = { sections: [{ blocks: [
    { kind: "explain", text: "A vers 7 versszakból áll, összesen 88 sorból. A 15. versszak a csúcspont." },
    { kind: "explain", text: "A versszakok 8 sorosak (a 12. versszak 6 soros). Írj két hangot az első két versszakból!" },
  ] }] };
  const v = quoteGate({ lesson, authentic: csaladiKor() });
  assert.deepEqual(v.structural.map((s) => s.claim), ["7 versszakból", "88 sorból", "15. versszak"]);
  const multi = quoteGate({ lesson, authentic: [...csaladiKor(), { title: "Más vers", text: "Egy sor\nKét sor\n\nHárom sor\nNégy sor" }] });
  assert.deepEqual(multi.structural, [], "több hiteles szövegnél a szerkezet nem ítélhető");
});

test("hiteles szöveg nélkül a kapu nem ítél (a hiányt a motor jelzi)", () => {
  const v = quoteGate({ lesson: bad, authentic: [] });
  assert.equal(v.ok, true);
  assert.equal(v.metrics.noAuthentic, 1);
});

test("irodalmi lecke felismerése: irodalom / olvasás tantárgy; „nyelv és irodalom” csak megnevezett művel; korpusz-cím bármely tantárgynál", () => {
  assert.equal(isLiteratureLesson({ subject: "Magyar irodalom", titles: [bad.title] }), true);
  assert.equal(isLiteratureLesson({ subject: "Irodalom", titles: ["Odysseus"] }), true);
  assert.equal(isLiteratureLesson({ subject: "Olvasás", titles: ["Mesék"] }), true);
  assert.equal(isLiteratureLesson({ subject: "Magyar nyelv és irodalom", titles: ["Szophoklész: Antigoné"] }), true);
  assert.equal(isLiteratureLesson({ subject: "Magyar nyelv és irodalom", titles: ["A főnév és a melléknév"] }), false);
  assert.equal(isLiteratureLesson({ subject: "matematika", titles: ["Háromszögek területe"] }), false);
  assert.equal(isLiteratureLesson({ subject: "Ének-zene", titles: ["Családi kör megzenésítve"] }), true);
});

test("üzemmód: STUDIO_QUOTE_GATE = report | enforce | off; hiány / érvénytelen → report", () => {
  assert.equal(quoteGateMode({}), "report");
  assert.equal(quoteGateMode({ STUDIO_QUOTE_GATE: "enforce" }), "enforce");
  assert.equal(quoteGateMode({ STUDIO_QUOTE_GATE: " OFF " }), "off");
  assert.equal(quoteGateMode({ STUDIO_QUOTE_GATE: "igen" }), "report");
});

test("csatolt hiteles szöveg: szöveg / objektum; üres és túl hosszú elutasítva", () => {
  assert.deepEqual(attachedAuthenticText("  vers  ", "Cím"), { title: "Cím", text: "vers", origin: "admin" });
  assert.equal(attachedAuthenticText({ title: "Családi kör", author: "Arany János", text: "Este van" })?.author, "Arany János");
  assert.equal(attachedAuthenticText("   "), null);
  assert.equal(attachedAuthenticText("x".repeat(AUTHENTIC_TEXT_MAX_CHARS + 1)), null);
  assert.equal(attachedAuthenticText(42), null);
});

test("javító folt: csak a megjelenő mezők cserélődnek, a gépi mezők érintetlenek; érvénytelen folt → null", () => {
  assert.equal(parseQuoteRepair({}), null);
  assert.equal(parseQuoteRepair({ replacements: [{ from: "", to: "x" }] }), null);
  const patch = parseQuoteRepair({ replacements: [{ from: "rokkolni, fonni", to: "Feketén bólingat az eperfa lombja" }, { from: 1, to: "x" }] })!;
  assert.equal(patch.replacements.length, 1);
  const lesson = { id: "rokkolni, fonni", sections: [{ blocks: [{ kind: "explain", text: "„S az asszonyok rokkolni, fonni”" }] }] };
  const { lesson: out, applied } = applyQuoteRepair(lesson, patch);
  assert.equal(applied, 1);
  assert.equal(out.id, "rokkolni, fonni");
  assert.equal(out.sections[0].blocks[0].text, "„S az asszonyok Feketén bólingat az eperfa lombja”");
  const v = quoteGate({ lesson: bad, authentic: csaladiKor() });
  // Célzott folt: csak a kifogásolt idézetet / állítást érintő csere marad (rövid, általános szövegrész nem írható át).
  const targets = quoteRepairTargets(v);
  assert.ok(targets.includes("7 versszakból"));
  assert.equal(parseQuoteRepair({ replacements: [{ from: "a", to: "b" }, { from: "Arany János", to: "X" }] }, targets), null);
  assert.equal(parseQuoteRepair({ replacements: [{ from: "7 versszakból", to: "14 versszakból" }] }, targets)?.replacements.length, 1);
  const request = quoteRepairRequest(v, csaladiKor());
  assert.match(request, /^A PROGRAM ELLENŐRZÉSE \(irodalmi idézet-kapu\)/u);
  assert.match(request, /"replacements"/u);
  assert.match(request, /Este van, este van: kiki nyúgalomba!/u, "a hiteles szöveg ADATként a kérésben");
});

test("Studio kérés: az opcionális hiteles műszöveg (authenticText) elfogadva, a túl hosszú elutasítva", () => {
  const files = [{ name: "a.txt", kind: "text", content: "x" }];
  const ok = parseOneStepRequest({ files, authenticText: "Este van, este van" });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.data.authenticText, "Este van, este van");
  assert.equal(parseOneStepRequest({ files, authenticText: "x".repeat(AUTHENTIC_TEXT_MAX_CHARS + 1) }).ok, false);
});

test("review #710: „A költő ezt írja:” bevezetésű kitalált idézet bukik; a tanulói mondat továbbra sem műidézet", () => {
  const lesson = { sections: [{ blocks: [{ kind: "explain", text: "A költő ezt írja: „S az asszonyok rokkolni, fonni / Házunk előtt ülének össze”." }] }] };
  const v = quoteGate({ lesson, authentic: csaladiKor() });
  assert.equal(v.ok, false);
  assert.equal(v.badQuotes.length, 1);
  assert.equal(introducedAsNotTheWork("Egy tanuló ezt írja: "), true);
  assert.equal(introducedAsNotTheWork("A költő ezt írja: "), false);
  assert.equal(introducedAsNotTheWork("Egy tanuló a vers sorát idézi: "), false, "a tanuló a VERSET idézi");
  assert.equal(introducedAsNotTheWork("Ezt mondja: "), false, "a puszta „ezt mondja” nem más beszélő");
});

test("review #710: a csatolt és a korpuszbeli példány egy műnek számít — a szerkezet így is mérődik", () => {
  const [ck] = csaladiKor();
  const attached = { title: "Családi kör (csatolt)", text: ck.text, origin: "admin" as const };
  assert.equal(distinctAuthenticTexts([attached, ck]).length, 1);
  const merged = distinctAuthenticTexts([attached, ck])[0];
  assert.equal(merged.text, attached.text, "a csatolt szöveg marad");
  assert.equal(merged.origin, "admin");
  assert.deepEqual(merged.variants, ck.variants, "a korpusz helyesírási változatai megmaradnak");
  assert.equal(merged.author, "Arany János");
  const modern = { sections: [{ blocks: [{ kind: "explain", text: "A vers első sora: „Este van, este van: kiki nyugalomba!”" }] }] };
  assert.equal(quoteGate({ lesson: modern, authentic: [attached, ck] }).ok, true, "a „nyugalomba” változat a csatolt szöveg mellett is elfogadott");
  // Modernizált helyesírású csatolt szöveg: a belőle szó szerint vett sor és a régi alak is egyezik (a leképezés szimmetrikus).
  const modernized = { ...attached, text: ck.text.replace("nyúgalomba", "nyugalomba") };
  const archaic = { sections: [{ blocks: [{ kind: "explain", text: "A vers első sora: „Este van, este van: kiki nyúgalomba!”" }] }] };
  assert.equal(quoteGate({ lesson: modern, authentic: [modernized, ck] }).ok, true, "modern idézet a modernizált csatolmány mellett");
  assert.equal(quoteGate({ lesson: archaic, authentic: [modernized, ck] }).ok, true, "régi alakú idézet a modernizált csatolmány mellett");
  // Egymás melletti előfordulás is cserélődik (szóhatáros csere).
  const twice = { title: "Próba", text: "egy sor itt\nmásik sor\n\nés nyugalomba nyugalomba megy\nvége", variants: { nyugalomba: "nyúgalomba" } };
  assert.equal(quoteGate({ lesson: { sections: [{ blocks: [{ kind: "explain", text: "A vers sora: „és nyúgalomba nyugalomba megy”" }] }] }, authentic: [twice] }).ok, true);
  assert.equal(distinctAuthenticTexts([ck, { title: "Más vers", text: "Egészen más sorok\nitt állnak most\n\nés még egy versszak\nzárja" }]).length, 2);
  const lesson = { sections: [{ blocks: [{ kind: "explain", text: "A vers 7 versszakból áll." }] }] };
  assert.deepEqual(quoteGate({ lesson, authentic: [attached, ck] }).structural.map((s) => s.claim), ["7 versszakból"]);
});

test("review #710: a 400 karakternél hosszabb (versszaknyi) kitalált idézet is mérődik", () => {
  const long = Array.from({ length: 12 }, (_, i) => `S az asszonyok rokkolni fonni ülnek ${i}. este a tornácon`).join(" / ");
  assert.ok(long.length > 400 && long.length < QUOTE_MAX_CHARS);
  const v = quoteGate({ lesson: { sections: [{ blocks: [{ kind: "explain", text: `A vers 2. versszaka: „${long}”` }] }] }, authentic: csaladiKor() });
  assert.equal(v.ok, false);
  assert.equal(v.badQuotes.length, 1);
});

/* IRODALOM-SZOVEG-AUTO-LETOLTES (docs/specs/2026-12-06-irodalom-szoveg-auto.md): with texts fetched for works only MENTIONED in the
   lesson (not the lesson's own work), the attribution is strict — the real false positives of the two stuck drafts (8b20e337,
   92988dd6: a pupil's statement, an everyday sentence, a story prompt) are not "work quotes"; a quote naming the work still is. */
const fetchedWorks = () => {
  const pages = (recordedWikisource as { pages: Record<string, string> }).pages;
  return [
    { title: "Füstbement terv", author: "Petőfi Sándor", text: wikitextToPlain(pages["Füstbement terv"]), source: "https://hu.wikisource.org/wiki/F%C3%BCstbement_terv", origin: "fetched" as const },
    { title: "Egy estém otthon", author: "Petőfi Sándor", text: wikitextToPlain(pages["Egy estém otthon"]), source: "https://hu.wikisource.org/wiki/Egy_est%C3%A9m_otthon", origin: "fetched" as const },
  ];
};
const genreLesson = { title: "Mesék és mondák", sections: [{ blocks: [
  { kind: "explain", text: "Valaki azt mondja: „A tervem füstbe ment.” Melyik tanult vers címe jut eszedbe, és ki írta?" },
  { kind: "explain", text: "Kati azt állítja: „Ez a mese verses, mert ismerjük a szerzőjét.” Mi a hiba a gondolatmenetében?" },
  { kind: "explain", text: "Melyik mesefajtába sorolod ezt a történetet, és miért? „Egy medve és egy nyúl vitatkozik, a nyúl furfangosan meggyőzi a medvét.”" },
] }] };

test("IRODALOM-SZOVEG-AUTO strict attribution: unattributed example sentences of a genre lesson pass; the default mode flagged them", () => {
  const strict = quoteGate({ lesson: genreLesson, authentic: fetchedWorks(), attribution: "strict" });
  assert.equal(strict.ok, true, JSON.stringify(strict.problems));
  assert.equal(strict.metrics.unattributed, 3);
  const loose = quoteGate({ lesson: genreLesson, authentic: fetchedWorks() });
  assert.ok(loose.badQuotes.some((b) => b.quote === "A tervem füstbe ment."), "the default attribution counts 'mondja' as a work quote");
});

test("IRODALOM-SZOVEG-AUTO strict attribution: a quote that names the work (or a verse intro) is still checked verbatim", () => {
  const lesson = { sections: [{ blocks: [
    { kind: "explain", text: "Petőfi Sándor: Egy estém otthon — a vers így kezdődik: „Borozgatánk apámmal; Ivott a jó öreg”." },
    { kind: "explain", text: "Az Egy estém otthon második versszaka: „Soká nem voltam otthon, oly rég nem láttalak”." },
    { kind: "explain", text: "A vers első sora: „Egész nap úton hazafelé”." },
  ] }] };
  const v = quoteGate({ lesson, authentic: fetchedWorks(), attribution: "strict" });
  assert.equal(v.metrics.verified, 1);
  assert.deepEqual(v.badQuotes.map((b) => b.quote), ["Soká nem voltam otthon, oly rég nem láttalak", "Egész nap úton hazafelé"]);
});
