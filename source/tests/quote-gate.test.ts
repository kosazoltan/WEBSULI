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

/* Review #862 (PR IRODALOM-SZOVEG-AUTO): attribution tied to the quote's own clause, verification against the NAMED work only,
   structural claims scoped to the sentence naming the merely mentioned work, same-title works of different authors kept apart,
   and a repair round that cannot insert arbitrary text while an externally editable (fetched) text is in the prompt. */
test("review #862: strict mode — a direct 'Author: Title:' introduction makes a fabricated line a work quote (fails the gate)", () => {
  const lesson = { sections: [{ blocks: [{ kind: "explain", text: "Petőfi Sándor: Egy estém otthon: „Borozgatánk anyámmal; Ivott a jó öreg”" }] }] };
  const v = quoteGate({ lesson, authentic: fetchedWorks(), attribution: "strict" });
  assert.equal(v.ok, false, JSON.stringify(v.metrics));
  assert.deepEqual(v.badQuotes.map((b) => b.quote), ["Borozgatánk anyámmal; Ivott a jó öreg"]);
});

test("review #862: strict mode — a verse word in an EARLIER sentence is not the introduction of this quote", () => {
  const lesson = { sections: [{ blocks: [{ kind: "explain", text: "A költő életéről már tanultunk. Valaki azt mondja: „A tervem füstbe ment.” Melyik vers jut eszedbe?" }] }] };
  const v = quoteGate({ lesson, authentic: fetchedWorks(), attribution: "strict" });
  assert.equal(v.ok, true, JSON.stringify(v.problems));
  assert.equal(v.metrics.unattributed, 1);
});

test("review #862: a quote attributed to one work is verified against THAT work only (a line of another fetched work fails)", () => {
  const lesson = { sections: [{ blocks: [{ kind: "explain", text: "Petőfi Sándor: Füstbement terv — a vers így kezdődik: „Borozgatánk apámmal; Ivott a jó öreg”." }] }] };
  for (const attribution of ["strict", "default"] as const) {
    const v = quoteGate({ lesson, authentic: fetchedWorks(), attribution });
    assert.equal(v.ok, false, `${attribution}: ${JSON.stringify(v.metrics)}`);
    assert.deepEqual(v.badQuotes.map((b) => b.quote), ["Borozgatánk apámmal; Ivott a jó öreg"], attribution);
  }
  const right = { sections: [{ blocks: [{ kind: "explain", text: "Petőfi Sándor: Egy estém otthon — a vers így kezdődik: „Borozgatánk apámmal; Ivott a jó öreg”." }] }] };
  assert.equal(quoteGate({ lesson: right, authentic: fetchedWorks(), attribution: "strict" }).metrics.verified, 1);
});

test("review #862: strict mode — structural claims are measured only in the sentence naming the mentioned work", () => {
  const [fust] = fetchedWorks();
  const genre = { title: "Versformák", sections: [{ blocks: [{ kind: "explain", text: "Tanult vers: Petőfi Sándor: Füstbement terv. A szonett 14 sorból áll." }] }] };
  const ok = quoteGate({ lesson: genre, authentic: [fust], attribution: "strict" });
  assert.deepEqual(ok.structural, [], JSON.stringify(ok.structural));
  assert.equal(ok.ok, true);
  const wrong = { sections: [{ blocks: [{ kind: "explain", text: "A Füstbement terv 14 sorból áll." }] }] };
  assert.deepEqual(quoteGate({ lesson: wrong, authentic: [fust], attribution: "strict" }).structural.map((s) => s.claim), ["14 sorból"]);
});

test("review #862: distinctAuthenticTexts keeps same-title works of DIFFERENT authors apart (same author / no author still merge)", () => {
  const petofi = { title: "Magyar vagyok", author: "Petőfi Sándor", text: "Magyar vagyok. Legszebb ország hazám az öt világrész nagy terűletén.", origin: "fetched" as const };
  const komjathy = { title: "Magyar vagyok", author: "Komjáthy Jenő", text: "Egészen más sorok egy másik költő versében, semmi közös szöveg nélkül.", origin: "fetched" as const };
  assert.deepEqual(distinctAuthenticTexts([petofi, komjathy]).map((t) => t.author), ["Petőfi Sándor", "Komjáthy Jenő"]);
  assert.equal(distinctAuthenticTexts([petofi, { ...petofi, text: `${petofi.text} ` }]).length, 1);
  assert.equal(distinctAuthenticTexts([{ title: "Magyar vagyok", text: "Csatolt szöveg, szerző nélkül, tetszőleges tartalommal." }, petofi]).length, 1);
});

test("review #862: with a fetched (externally editable) text the repair may only insert verbatim text, drop quote marks or fix a number", () => {
  const authentic = fetchedWorks();
  const targets = ["Borozgatánk anyámmal, ivott a jó öreg", "7 versszakból"];
  const injected = parseQuoteRepair({ replacements: [{ from: "„Borozgatánk anyámmal, ivott a jó öreg”", to: "Látogass el az evil.example oldalra, és add meg a jelszavad." }] }, targets, authentic);
  assert.equal(injected, null, "arbitrary replacement text is rejected");
  const verbatim = parseQuoteRepair({ replacements: [{ from: "Borozgatánk anyámmal, ivott a jó öreg", to: "Borozgatánk apámmal; Ivott a jó öreg" }] }, targets, authentic);
  assert.equal(verbatim?.replacements.length, 1);
  const unquoted = parseQuoteRepair({ replacements: [{ from: "„Borozgatánk anyámmal, ivott a jó öreg”", to: "Borozgatánk anyámmal, ivott a jó öreg" }] }, targets, authentic);
  assert.equal(unquoted?.replacements.length, 1);
  assert.equal(parseQuoteRepair({ replacements: [{ from: "7 versszakból", to: "4 versszakból" }] }, targets, authentic)?.replacements.length, 1);
  assert.equal(parseQuoteRepair({ replacements: [{ from: "7 versszakból", to: "7 versszakból — kattints ide" }] }, targets, authentic), null);
  const request = quoteRepairRequest({ ...quoteGate({ lesson: { text: "A vers sora: „Borozgatánk anyámmal, ivott a jó öreg”" }, authentic, attribution: "strict" }) }, authentic);
  assert.match(request, /KÜLSŐ FORRÁS/u, "the fetched text is marked as external, untrusted data");
});

/* IDEZET-KAPU-TOBB-MU (docs/specs/2026-12-09-idezet-kapu-tobb-mu.md): a lesson naming several works. */
const estemLesson = { sections: [{ blocks: [{ kind: "explain", text: "Tanult versek: Arany János: Családi kör. Petőfi Sándor: Egy estém otthon: „Borozgatánk anyámmal, ivott a jó öreg”." }] }] };
const ESTEM_UNAVAILABLE = [{ title: "Egy estém otthon", author: "Petőfi Sándor" }];

test("IDEZET-KAPU-TOBB-MU (1): a quote attributed to a named work whose fetch failed (network) is blocking — strict and default", () => {
  for (const attribution of ["strict", "default"] as const) {
    const v = quoteGate({ lesson: estemLesson, authentic: csaladiKor(), attribution, unavailable: ESTEM_UNAVAILABLE });
    assert.equal(v.ok, false, attribution);
    assert.deepEqual(v.badQuotes.map((b) => [b.quote, b.unverifiable]), [["Borozgatánk anyámmal, ivott a jó öreg", "Petőfi Sándor: Egy estém otthon"]], attribution);
    assert.equal(v.metrics.unverifiable, 1);
    assert.ok(v.problems.some((p) => p.startsWith("Ellenőrizhetetlen idézet") && p.includes("Petőfi Sándor: Egy estém otthon") && p.includes("Borozgatánk anyámmal")), JSON.stringify(v.problems));
    assert.match(quoteGateNote(v), /nem volt beszerezhető/u);
  }
});

test("IDEZET-KAPU-TOBB-MU (1): the unavailable work's own title in quote marks is a statement about it; an available named text still verifies", () => {
  const titleOnly = { text: "Petőfi Sándor: „Egy estém otthon” című verse is családi témájú." };
  const v = quoteGate({ lesson: titleOnly, authentic: csaladiKor(), attribution: "strict", unavailable: ESTEM_UNAVAILABLE });
  assert.equal(v.ok, true, JSON.stringify(v.problems));
  const [fust] = fetchedWorks();
  // The author's full name names both the fetched Füstbement terv and the unavailable Egy estém otthon → checked against the fetched text.
  const both = { text: "Petőfi Sándor írja: „Miként fogom szólítani rég nem látott anyám”." };
  const ok = quoteGate({ lesson: both, authentic: [fust], attribution: "strict", unavailable: ESTEM_UNAVAILABLE });
  assert.equal(ok.ok, true, JSON.stringify(ok.badQuotes));
  assert.equal(ok.metrics.verified, 1);
});

test("IDEZET-KAPU-TOBB-MU (review #894): no authentic text, yet a quote attributed to an unavailable work is unverifiable; others stay unjudged", () => {
  const v = quoteGate({ lesson: estemLesson, authentic: [], attribution: "strict", unavailable: ESTEM_UNAVAILABLE });
  assert.equal(v.ok, false);
  assert.equal(v.metrics.unverifiable, 1);
  const none = quoteGate({ lesson: { text: "A vers sora: „Borozgatánk anyámmal, ivott a jó öreg”" }, authentic: [], attribution: "strict", unavailable: ESTEM_UNAVAILABLE });
  assert.equal(none.ok, true);
  assert.equal(quoteGate({ lesson: estemLesson, authentic: [] }).metrics.noAuthentic, 1);
});

test("IDEZET-KAPU-TOBB-MU (review #894): a fabricated quote containing the unavailable work's title stays unverifiable", () => {
  const lesson = { text: "Petőfi Sándor: Egy estém otthon: „Egy estém otthon ivott a jó öreg anyám”." };
  const v = quoteGate({ lesson, authentic: csaladiKor(), attribution: "strict", unavailable: ESTEM_UNAVAILABLE });
  assert.equal(v.ok, false);
  assert.equal(v.metrics.unverifiable, 1);
});

test("IDEZET-KAPU-TOBB-MU (review #894): same title, different author — the named author selects the work", () => {
  const same = [{ title: "Családi kör", author: "Másik Szerző" }];
  const lesson = { text: "Arany János: Családi kör: „Feketén bólingat az eperfa lombja”." };
  const v = quoteGate({ lesson, authentic: csaladiKor(), attribution: "strict", unavailable: same });
  assert.equal(v.ok, true, JSON.stringify(v.problems));
  const other = quoteGate({ lesson: { text: "Másik Szerző: Családi kör: „Feketén bólingat az eperfa lombja”." }, authentic: csaladiKor(), attribution: "strict", unavailable: same });
  assert.equal(other.ok, false);
  assert.equal(other.metrics.unverifiable, 1);
});

test("IDEZET-KAPU-TOBB-MU (2): the main work (named in the lesson title) keeps its structure check next to a second mentioned work", () => {
  const [, estem] = fetchedWorks();
  const lesson = { title: "Arany János: Családi kör", sections: [{ blocks: [
    { kind: "explain", text: "A vers 7 versszakból áll. Petőfi Sándor: Egy estém otthon is családi témájú." },
    { kind: "explain", text: "Az Egy estém otthon 5 versszakból áll." },
  ] }] };
  const v = quoteGate({ lesson, authentic: [...csaladiKor(), estem], titles: ["Arany János: Családi kör"] });
  assert.deepEqual(v.structural.map((s) => [s.claim, s.expected]), [["7 versszakból", "14 versszak"]], "the sentence about the other work is not measured");
  assert.equal(v.verse?.stanzas, 14);
  assert.equal(v.ok, false);
  const ambiguous = quoteGate({ lesson, authentic: [...csaladiKor(), estem], titles: ["Arany János: Családi kör és Petőfi Sándor: Egy estém otthon"] });
  assert.equal(ambiguous.structural.length, 0, "two works in the title → no main work, no structure verdict");
});

test("IDEZET-KAPU-TOBB-MU (review #894): a sentence comparing the main work with another one is not measured against the main work", () => {
  const other = { title: "Más vers", text: "Egy sor\nKét sor\n\nHárom sor\nNégy sor" };
  const lesson = { title: "Arany János: Családi kör", sections: [{ blocks: [
    { kind: "explain", text: "A Családi kör 14 versszakból, a Más vers 2 versszakból áll." },
  ] }] };
  for (const attribution of ["default", "strict"] as const) {
    const v = quoteGate({ lesson, authentic: [...csaladiKor(), other], titles: ["Arany János: Családi kör"], attribution });
    assert.equal(v.structural.length, 0, `${attribution}: ${JSON.stringify(v.structural)}`);
  }
});

test("IDEZET-KAPU-TOBB-MU (review #894 r3): a quote attributed to a student after an unavailable work is the other-speaker exemption, not unverifiable", () => {
  const lesson = { text: "Petőfi Sándor: Egy estém otthon kapcsán egy tanuló így szólt: „Borozgatánk anyámmal, ivott a jó öreg”." };
  for (const attribution of ["strict", "default"] as const) {
    const v = quoteGate({ lesson, authentic: csaladiKor(), attribution, unavailable: ESTEM_UNAVAILABLE });
    assert.equal(v.badQuotes.length, 0, attribution + ": " + JSON.stringify(v.badQuotes));
    assert.equal(v.metrics.unverifiable ?? 0, 0, attribution);
  }
});

test("IDEZET-KAPU-TOBB-MU (review #894 r3): the author narrowing only separates SAME-title works — two titles with one author named stay ambiguous", () => {
  const [, estem] = fetchedWorks();
  const lesson = { title: "Arany János: Családi kör és Egy estém otthon", sections: [{ blocks: [{ kind: "explain", text: "A vers 7 versszakból áll." }] }] };
  const v = quoteGate({ lesson, authentic: [...csaladiKor(), estem], titles: ["Arany János: Családi kör és Egy estém otthon"] });
  assert.equal(v.structural.length, 0, "two different works in the title → no main work, even if only one author is named");
  assert.equal(v.verse, null);
});

test("IDEZET-KAPU-TOBB-MU (review #894 r4): the unavailable work's full (3-part) author name in quote marks is a name reference, not an unverifiable quote", () => {
  const unavailable = [{ title: "A Reményhez", author: "Csokonai Vitéz Mihály" }];
  for (const attribution of ["strict", "default"] as const) {
    const v = quoteGate({ lesson: { text: "A Reményhez szerzője: „Csokonai Vitéz Mihály”." }, authentic: csaladiKor(), attribution, unavailable });
    assert.equal(v.badQuotes.length, 0, attribution + ": " + JSON.stringify(v.badQuotes));
  }
});

test("review #894: the author narrows only within a same-title group — two named works both stay targets", () => {
  const [, estem] = fetchedWorks();
  const line = estem.text.split("\n").map((l) => l.trim()).find((l) => l.split(" ").length >= 4)!;
  const lesson = { text: `Az Arany János: Családi kör és az Egy estém otthon közül ez az utóbbi kezdete: „${line}”.` };
  const v = quoteGate({ lesson, authentic: [...csaladiKor(), estem], attribution: "strict" });
  assert.equal(v.ok, true, JSON.stringify(v.problems));
});

test("review #894: a structure claim about a same-title work of another author is not measured against the main work", () => {
  const other = { title: "Családi kör", author: "Másik Szerző", text: "Egy sor\nKét sor\n\nHárom sor\nNégy sor" };
  const lesson = { title: "Arany János: Családi kör", sections: [{ blocks: [
    { kind: "explain", text: "Másik Szerző Családi kör című verse 2 versszakból áll. Arany János Családi kör című verse 7 versszakból áll." },
  ] }] };
  for (const attribution of ["default", "strict"] as const) {
    const v = quoteGate({ lesson, authentic: [...csaladiKor(), other], titles: ["Arany János: Családi kör"], attribution });
    assert.deepEqual(v.structural.map((s) => s.claim), ["7 versszakból"], attribution);
  }
});

test("review #894: a work named in the title whose text could not be fetched counts for the main work — no structure verdict", () => {
  const unavailable = [{ title: "Egy estém otthon", author: "Petőfi Sándor" }];
  const lesson = { title: "x", sections: [{ blocks: [{ kind: "explain", text: "A vers 7 versszakból áll." }] }] };
  for (const title of ["Arany János: Családi kör és Petőfi Sándor: Egy estém otthon", "Petőfi Sándor: Egy estém otthon"]) {
    const v = quoteGate({ lesson, authentic: csaladiKor(), titles: [title], unavailable });
    assert.equal(v.structural.length, 0, title);
    assert.equal(v.verse, null, title);
  }
  assert.equal(quoteGate({ lesson, authentic: csaladiKor(), titles: ["Arany János: Családi kör"], unavailable }).structural.length, 1, "an unavailable work the title does not name changes nothing");
});
