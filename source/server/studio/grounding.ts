import { readCrossword, readWordSearch } from "../../shared/word-grid";
import { readCategorize, readDecision, readDidYouKnow, readFlashcards, readFlipCard, readHighlight, readStepReveal, readTrueFalse } from "../../shared/try-scoring";
import type { MapConcept } from "./coverage";
import { renderedVisualTexts } from "../../shared/lesson-visual-params";
import { containsFormula, formulaKey } from "../../shared/formula-text";

/**
 * #196 — MEGALAPOZOTTSÁG: a `coversConceptIds` címke állítás, nem bizonyíték.
 *
 * MÉRVE ÉLESBEN (Kristóf-lecke, 2026-09-06, map c53973f8): a feltöltött forrás
 * 8. osztályos geometria volt (T = a·ma/2, K = d·π, körgyűrű, körcikk), a
 * tudás-térkép ezt helyesen kivonatolta, a szerző mégis 4. osztályos
 * helyiértéket írt — és a fedettségi kapu `core 7/7`, `supporting 15/15`,
 * `ok: true` értékkel átengedte. Ok: a kapu KIZÁRÓLAG az ID-címkéket számolta
 * (`ids.has(c.localId)`), a blokk szövegét soha nem nézte. A modell ráírta a
 * „Háromszög területe" (C01) címkét egy helyiérték-magyarázatra.
 *
 * Ez a modul a címkét a blokk SZÖVEGÉHEZ köti: egy fogalom csak akkor számít
 * tanítottnak, ha a fogalom megnevezésének érdemi szavai meg is jelennek a
 * blokkban. Így a „megkerülöm a forrást, de ráírom a címkét" út zárva van.
 *
 * Szándékosan determinisztikus (nincs modellhívás): egy kapunak, ami a
 * hallucinációt fogja, nem szabad maga is hallucinálnia.
 */

/** Ékezetlenített, kisbetűs alak — a magyar ragozás miatt szótő-egyezést nézünk. */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/π/g, " pi ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Magyar toldalékok miatt a teljes szóegyezés túl szigorú („terület" vs
 * „területét"). A szó első 5 karaktere elég megkülönböztető ehhez a feladathoz,
 * és nem ad hamis találatot a fogalmak között (mérve: „terulet" vs „teglalap").
 */
const STEM_LEN = 5;
const stem = (word: string): string => word.slice(0, STEM_LEN);

/** A fogalom megnevezésének érdemi szavai — a rövid kötőszavak nem számítanak. */
function significantWords(term: string): string[] {
  return normalizeText(term)
    .split(" ")
    .filter((w) => w.length >= 3 || w === "pi");
}

/**
 * Megalapozott-e a címke: a fogalom megnevezésének MINDEN érdemi szava
 * megjelenik-e a blokk szövegében (szótő szinten).
 *
 * A „minden szó" szándékosan szigorú: a „Kör területe" fogalmat nem alapozza meg
 * önmagában a „terület" szó egy téglalapos mondatban — pontosan ez a
 * félrecímkézés volt az élő hiba.
 */
export function checkGrounding(blockText: string, concept: MapConcept): boolean {
  // #196: `term` nélkül a megalapozottság NEM MÉRHETŐ (régi fixture-ök, régi
  // térkép-sorok). Ilyenkor nem buktatunk vakon — egy kapu, ami mérés nélkül
  // mond ítéletet, ugyanolyan hazug, mint amelyik mérés nélkül átenged.
  // A hívó (`groundingReport`) ezért csak a `term`-mel rendelkező fogalmakat adja ide.
  const words = significantWords(concept.term ?? "");
  // Spec 2026-10-04-elo-proba-leletek (0. pont; mérve: job bce352a5 50/52, job 3b4b165c 74/74 hamis lelet): a KÉPLET-fogalom
  // („5+(+8)”, „9-(-6)”) szavai rövidek, az érdemi szólista üres — eddig itt azonnal `false` lett, a blokk szó szerinti
  // „5+(+8)=+13”-a mellett is. A képlet a fogalom megnevezése: előjel-pontosan keressük. Se szó, se képlet: nem mérhető
  // → nem megalapozott (változatlan).
  const formula = formulaOf(concept.term ?? "");
  // Review #184 (Codex): a képlet-ágat a KÉPLET megléte választja, nem a szószám („500+480” számai ≥3 karakteresek).
  // Spec 2026-10-05-bank-determinisztikus-normalizalas (mért: job 5b33202a, a kapu 4 hamis lelettel állt meg): a csak RÖVIDÍTÉSBŐL álló
  // fogalom („Kr. u. / i. sz.”) érdemi szólistája üres — a blokk szó szerinti „Kr. u. / i. sz.” szövege mellett is bukott. Ilyenkor a
  // teljes kifejezés szóhatáros előfordulása dönt (legalább két rövid szóból, hogy egy magányos betű ne igazoljon).
  // Spec 2026-10-19-rovid-fogalom-megalapozas (mérve: „Where I Live” 639b5201 / 6f1158ce / 55736ce3): az EGYSZAVAS, 1–2 betűs NÉV
  // („a”, „an”) érdemi szólistája is üres — itt eddig azonnal hamis lett, így a lecke semmilyen tartalommal nem mehetett át. Az ilyen
  // nevet lent, a „< 4 szó” védelem UTÁN a saját szabálya (`shortTermGrounded`) dönti el.
  let shortName = "";
  if (words.length === 0 && !formula) {
    const phrase = normalizeText(concept.term ?? "").trim();
    if (phrase.split(" ").length >= 2 && ` ${normalizeText(blockText)} `.includes(` ${phrase} `)) return true;
    if (!phrase || phrase.includes(" ")) return false;
    shortName = phrase;
  }

  // Képlet-fogalomnál CSAK az előjel-pontos képlet dönt: az idézet-számok tartaléka előjel-vak („9-(+6)=+3” számai a „9-(-6)=+3”
  // fogalmat is „megalapoznák”), a testvér-fogalmak definíciói pedig szinte szó szerint azonosak. Spec 2026-10-04-kepletbiztos-
  // heurisztikak (3. pont): a képlet-ág a „< 4 szó” szabály ELŐTT fut — a „-5-(-8) = ___” ellenőrző blokk a képletet gyakoroltatja.
  if (formula) return formulaPresent(formula, blockText);

  const haystack = normalizeText(blockText);
  // Egy pár szavas blokk nem taníthat fogalmat, bármit is állít a címke.
  if (haystack.split(" ").filter(Boolean).length < 4) return false;
  // Spec 2026-10-21-rovid-fogalom-ekezet (mérve: Az Erdő, job 952d0101): az ÉKEZETES rövid név („Őz” → „oz”) valódi szó, nem
  // téveszthető össze az ASCII funkciószavakkal („a”, „an”) — a rendes rövid szó szabálya dönt, az ékezetes alakon (ragozva is).
  if (shortName && isAccentedShortName(concept.term ?? "")) return accentedShortGrounded(concept, blockText);
  if (shortName) return shortTermGrounded(shortName, concept, blockText);

  const tokens = haystack.split(" ").filter(Boolean);
  const stems = new Set(tokens.map(stem));

  /*
   * M-5 (2026-09-07, próbafuttatáson mérve) — a RÖVID fogalomszavak ragozott
   * alakja eddig sosem egyezett. A `stem` az első 5 karaktert veszi, tehát a
   * három betűs „kör" („kor") sosem lett azonos a „körön" ötkarakteres tövével
   * („koron"). Hosszú szavaknál a vágás elvégzi a dolgát („terület"/„területét"
   * → „terul"), rövideknél viszont bármilyen toldalék elrontotta a mérést.
   *
   * A következmény nem apró: a kapu így a SZÁRAZ, kulcsszó-ismétlő szöveget
   * jutalmazta — a szerzőnek szó szerint bele kellett írnia a fogalom ragtalan
   * nevét. Épp azt a stílust kényszerítette ki, amit a tananyagon kifogásoltunk.
   *
   * A lazítás korlátja a KONJUNKCIÓ: a fogalom MINDEN érdemi szavának meg kell
   * lennie, ezért egy véletlen előtag-egyezés („korszak" a „kör"-re) önmagában
   * nem alapoz meg semmit.
   */
  const present = (word: string): boolean => {
    if (stems.has(stem(word))) return true;
    // Rövid szó (kör, sík, tér): a ragozott alak eleje egyezzen.
    if (word.length < STEM_LEN) return tokens.some((t) => t.startsWith(word));
    // Hosszabb szó: állhat ÖSSZETÉTEL belsejében is („összterülete", „alapterület").
    return tokens.some((t) => t.includes(stem(word)));
  };

  if (words.length > 0 && words.every(present)) return true;
  // Spec 2026-09-19 (mérve: UK-földrajz futás, angol forrás → magyar lecke): a fogalom NEVE a
  // forrás nyelvén van („The United Kingdom (UK)"), a tanítás magyarul („Egyesült Királyság").
  // A kurált magyar DEFINÍCIÓ érdemi szavai ugyanúgy a forrásból jönnek: ha azok legalább fele
  // (min. 2, vagy mind, ha rövidebb) a blokk saját szövegében áll, a címke megalapozott.
  const defWords = significantWords(concept.definition ?? "").filter((w) => !STOP_WORDS.has(w));
  if (defWords.length > 0) {
    const need = defWords.length < 2 ? defWords.length : Math.max(2, Math.ceil(defWords.length / 2));
    if (defWords.filter(present).length >= need) return true;
  }
  // Mérve (run 525b2797, Műveleti sorrend, 2026-09-19): a fogalom maga a forrás KIDOLGOZOTT
  // PÉLDÁJA („Zárójeles szorzás és osztás példája", idézet: „36 ÷ (3 · 2) – 3 …"), a blokk
  // ugyanezt a példát tanítja — a címke szavai („zárójeles", „példája") mégsem állnak a
  // szövegben, és a kapu egy teljes szerzői kört kért érte. Ha a forrás-idézet legalább két
  // különböző számot tartalmaz, és azok ≥ 75 %-a a blokkban is szerepel, a blokk a forrás
  // példáját dolgozza ki: megalapozott.
  return quoteNumbersPresent(concept.quote ?? concept.definition ?? "", haystack);
}

/**
 * Spec 2026-10-19-rovid-fogalom-megalapozas + review #326: egyszavas, 1–2 betűs név („a”, „an”) megalapozása. A forrás saját példája
 * („an armchair”) dönt; a definíció-tartalék CSAK akkor, ha a név megkülönböztetően, idézőjelben / kiemelve áll a blokkban („an”) —
 * különben a testvérfogalmak („a” / „an”) közös definíciószavai („névelő”, „hang”, „előtt”) egymást is megalapoznák. Az idézetszám-
 * tartalék itt nem fut.
 */
function shortTermGrounded(name: string, concept: MapConcept, blockText: string): boolean {
  // Spec 2026-10-21-rovid-fogalom-ekezet (mérve: job 8bc212f4): a forrás példái a definícióban is állhatnak („at noon”), ha az idézet
  // csak összefoglaló képlet („AT = óra, noon, night, weekend.”).
  if (shortTermExamplePresent(name, `${concept.quote ?? ""}\n${concept.definition ?? ""}`, blockText)) return true;
  // A `name` normalizált (csak a-z, 0-9), így regexben escape nélkül is biztonságos. Spec 2026-10-21-rovid-fogalom-ekezet: a csupa
  // nagybetűs név („AT:”) nagybetűs, önálló előfordulása is megkülönböztető — a kisbetűs „a” / „an” erre nem jogosult.
  const term = (concept.term ?? "").trim();
  const upperMarked = term.length >= 2 && term === term.toUpperCase() && term !== term.toLowerCase()
    && new RegExp(`(^|[^A-Za-z0-9])${name.toUpperCase()}(?![A-Za-z0-9])`).test(blockText);
  if (!upperMarked && !new RegExp(`[„"'“‚‘*«]\\s?${name}\\s?[”"'’‘“*»]`, "i").test(blockText)) return false;
  const tokens = normalizeText(blockText).split(" ").filter(Boolean);
  const stems = new Set(tokens.map(stem));
  const present = (word: string): boolean => stems.has(stem(word)) || (word.length < STEM_LEN ? tokens.some((t) => t.startsWith(word)) : tokens.some((t) => t.includes(stem(word))));
  const defWords = significantWords(concept.definition ?? "").filter((w) => !STOP_WORDS.has(w));
  if (defWords.length === 0) return false;
  const need = defWords.length < 2 ? defWords.length : Math.max(2, Math.ceil(defWords.length / 2));
  return defWords.filter(present).length >= need;
}

/** Spec 2026-10-21-rovid-fogalom-ekezet: a név ékezetes alakja (kisbetűs, NFC) — „Őz” → „őz”. */
const accentedForm = (term: string): string => term.trim().toLowerCase().normalize("NFC");
/** Ékezetes rövid név: az ékezetes alak nem csak a–z / 0–9 betűkből áll („őz”, „íj”), és egyetlen szó. */
export function isAccentedShortName(term: string): boolean {
  const form = accentedForm(term);
  return form.length > 0 && !/\s/.test(form) && /[^a-z0-9]/.test(form) && /^[\p{L}\p{N}]+$/u.test(form);
}
/** A blokk ékezetes szavai (kisbetűs, NFC). */
const accentedTokens = (text: string): string[] => text.toLowerCase().normalize("NFC").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/**
 * Review #363 (Copilot): a ragozott alak CSAK ellenőrzött magyar toldalékkal (többes jel, esetrag, birtokos jel, -val/-vel hasonult
 * alakja) — a puszta előtag-egyezés más szót is elfogadna („ősszel” az „ős”-re, „élőlények” az „él”-re).
 */
const HU_SUFFIX = new RegExp(
  "^(?:[aeoö]?k)?"
  // birtokos személyjel / birtoktöbbesítő („őseink”, „éle”, „őzünk”)
  + "(?:[aeoöá]?(?:aink|eink|aitok|eitek|aim|eim|aid|eid|aik|eik|ink|itok|itek|im|id|ik|ai|ei|unk|ünk|nk|tok|tek|tök|juk|jük|uk|ük|ja|je|a|e|i|m|d))?"
  + "(?:[aeoöáé]?(?:t|nak|nek|ban|ben|ba|be|ból|ből|ra|re|ról|ről|hoz|hez|höz|tól|től|nál|nél|on|en|ön|n|ig|ért|ként|ul|ül))?$",
  "u",
);
const isInflectionOf = (token: string, form: string): boolean => {
  if (!token.startsWith(form) || token === form) return false;
  const rest = token.slice(form.length);
  const last = form.slice(-1);
  return HU_SUFFIX.test(rest) || new RegExp(`^(?:[aeoö]?k[aeo]?)?${last}(?:al|el|á|é)$`, "u").test(rest);
};
/**
 * Ékezetes rövid név: a pontos szó („őz”) önmagában megalapoz; a ragozott alak („őzek”, „őzzel”) mellé a definíció legalább egy érdemi
 * szava is kell (review #363: a ragozott alak többértelmű lehet — „élet” az „él” tárgyesete is).
 */
function accentedShortGrounded(concept: MapConcept, blockText: string): boolean {
  const form = accentedForm(concept.term ?? "");
  const tokens = accentedTokens(blockText);
  if (tokens.includes(form)) return true;
  if (!tokens.some((t) => isInflectionOf(t, form))) return false;
  const plain = normalizeText(blockText).split(" ").filter(Boolean);
  // A fogalom saját alakjai („éle” az „él”-nél) nem független bizonyíték — ugyanúgy illeszkednének a más jelentésű szóra („élet”).
  const own = normalizeText(form);
  const defWords = significantWords(concept.definition ?? "").filter((w) => !STOP_WORDS.has(w) && !w.startsWith(own));
  return defWords.some((w) => (w.length < STEM_LEN ? plain.some((t) => t.startsWith(w)) : plain.some((t) => t.includes(stem(w)))));
}

/**
 * Spec 2026-10-19-rovid-fogalom-megalapozas: rövid fogalomnév („an”) esetén a forrás-idézet PÉLDA-darabjai („an armchair”) közül
 * legalább egy szóhatárosan a blokkban van. A `=`-t tartalmazó darab („an = before vowel sounds”) magyarázat, nem példa; a puszta
 * egyszavas darab nem elég (a magyar „a” névelő mindenhol ott van).
 */
export function shortTermExamplePresent(term: string, quote: string, blockText: string): boolean {
  const name = normalizeText(term);
  if (!name) return false;
  const haystack = ` ${normalizeText(blockText)} `;
  return quote
    .split(/[,;:\n]/)
    .filter((part) => !part.includes("="))
    .map(normalizeText)
    .filter((part) => part.split(" ").length >= 2 && ` ${part} `.includes(` ${name} `))
    .some((part) => haystack.includes(` ${part} `));
}

/** Képlet-alak (közös modul, spec 2026-10-04-kepletbiztos-heurisztikak); `null`, ha a fogalom neve nem képlet. */
export function formulaOf(term: string): string | null {
  return formulaKey(term);
}

/** A blokk előjel-pontosan, önálló kifejezésként tartalmazza-e a képletet (közös modul: határok, mondatvégi írásjel, egyenlet-lánc). */
export function formulaPresent(formula: string, blockText: string): boolean {
  return containsFormula(blockText, formula);
}

/** Distinct numeric tokens of the source quote found in the block text (≥2 numbers, ≥75 % present). */
export function quoteNumbersPresent(quote: string, normalizedBlockText: string): boolean {
  // Digit runs only: `normalizeText` splits "3,5" into "3 5", so decimals compare part by part.
  const numbers = [...new Set(quote.match(/\d+/g) ?? [])];
  if (numbers.length < 2) return false;
  const tokens = new Set(normalizedBlockText.split(" ").filter(Boolean));
  const hits = numbers.filter((n) => tokens.has(n)).length;
  return hits >= Math.ceil(numbers.length * 0.75);
}

const STOP_WORDS = new Set(["egy", "hogy", "nem", "van", "vagy", "mint", "ami", "amely", "azt", "ezt", "the", "and", "with", "from", "that", "this", "are", "for", "also", "which", "into", "has", "have", "más", "több", "csak", "még", "már", "pedig", "mert", "után", "előtt", "között", "szerint", "akkor", "olyan", "ilyen", "minden", "való"]);

export type UngroundedClaim = {
  blockIndex: number;
  /** U4 (C4): a blokk fejezete — a célzott javítás ebből dolgozik, nem a lapított indexből számol vissza. */
  sectionIdx?: number;
  kind: string;
  conceptId: string;
  term: string;
  excerpt: string;
};

export type GroundingReport = {
  ok: boolean;
  ungrounded: UngroundedClaim[];
  /** A blokkok által ténylegesen (megalapozottan) tanított fogalom-azonosítók. */
  groundedIds: string[];
  /**
   * Hány címke volt egyáltalán MÉRHETŐ (van `term`). Ha ez 0, a kapu erről a
   * leckéről nem mondott ítéletet — ezt látni kell, nem elrejteni egy zöld
   * eredmény mögé.
   */
  measurable: number;
};

/** A blokk minden szöveges mezője — a fogalom bárhol megjelenhet benne. */
export function blockText(block: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["text", "question", "problem", "caption", "answer", "prompt"]) {
    const v = block[key];
    if (typeof v === "string") parts.push(v);
  }
  for (const key of ["steps", "options"]) {
    const v = block[key];
    if (Array.isArray(v)) parts.push(...v.filter((x): x is string => typeof x === "string"));
  }
  // The renderer's visible text is evidence (process steps, timeline events, phase names, illustration
  // labels…); arbitrary hidden animation metadata is not. Spec 2026-09-24: every kind, not only process.
  if (block.kind === "animate" && typeof block.animKind === "string") parts.push(...renderedVisualTexts(block.animKind, block.params));
  // The runtime displays these fields inside try.spec; ids/hidden answers are not evidence.
  if (block.kind === "try" && block.spec && typeof block.spec === "object") {
    const spec = block.spec as Record<string, unknown>;
    if (block.tryKind === "fillBlank" && typeof spec.text === "string") parts.push(spec.text);
    if (block.tryKind === "dragSort" && Array.isArray(spec.items)) {
      parts.push(...spec.items.filter((x): x is string => typeof x === "string"));
    }
    // V2a: a megjelenített szövegek (állítás, kiemelendő szöveg, kategória és elem, utasítás) bizonyítékok; a helyes válasz nem.
    if (block.tryKind === "trueFalseSeries") parts.push(...readTrueFalse(spec).statements.map((s) => s.text));
    if (block.tryKind === "highlight") { const h = readHighlight(spec); parts.push(h.text, ...(h.prompt ? [h.prompt] : [])); }
    if (block.tryKind === "categorize") { const c = readCategorize(spec); parts.push(...c.categories, ...c.items.map((i) => i.text)); }
    if ((block.tryKind === "numberLine" || block.tryKind === "estimate") && typeof spec.prompt === "string") parts.push(spec.prompt);
    // V3a: a kártyák látható szövege.
    if (block.tryKind === "flipCard") { const f = readFlipCard(spec); parts.push(f.front, f.back); }
    if (block.tryKind === "stepReveal") { const s = readStepReveal(spec); parts.push(...(s.title ? [s.title] : []), ...s.steps); }
    if (block.tryKind === "didYouKnow") parts.push(readDidYouKnow(spec).fact);
    if (block.tryKind === "decision") { const d = readDecision(spec); parts.push(d.situation, ...d.options.flatMap((o) => [o.text, o.consequence])); }
    if (block.tryKind === "flashcards") parts.push(...readFlashcards(spec).cards.flatMap((c) => [c.front, c.back]));
    // V5a: a szókereső (látható) szavai és a keresztrejtvény meghatározásai — review #616: a megfejtés rejtett válasz, nem bizonyíték.
    if (block.tryKind === "wordSearch") parts.push(...readWordSearch(spec).words);
    if (block.tryKind === "crossword") parts.push(...readCrossword(spec).entries.map((e) => e.clue));
    if (block.tryKind === "match" && Array.isArray(spec.pairs)) {
      for (const pair of spec.pairs) {
        if (pair && typeof pair.left === "string" && typeof pair.right === "string") parts.push(pair.left, pair.right);
      }
    }
  }
  return parts.join(" ");
}

/**
 * Végigméri a lecke blokkjait: melyik `coversConceptIds` címke van megalapozva a
 * blokk saját szövegében, és melyik nem.
 */
export function groundingReport(
  blocks: Array<Record<string, unknown>>,
  concepts: MapConcept[],
  /** Section index per block (same order as `blocks`); enables the same-section rule below. */
  sectionOf?: ReadonlyArray<number>,
): GroundingReport {
  const byId = new Map(concepts.map((c) => [c.localId, c]));
  const ungrounded: UngroundedClaim[] = [];
  const groundedIds = new Set<string>();
  let measurable = 0;

  const idsOf = (block: Record<string, unknown>) => Array.isArray(block.coversConceptIds)
    ? (block.coversConceptIds as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  /*
   * Mérve (run 525b2797 és 03542f43, Műveleti sorrend, 2026-09-19): a kapu 5 elutasításából 4
   * `example`/`try` blokk volt — a fejezet `explain` blokkja a fogalmat a saját szavaival tanítja
   * (megalapozott), a példa ugyanazt a szabályt számokkal gyakoroltatja, de a fogalom nevét
   * („szorzás és osztás elsőbbsége") nem ismétli. Egy-egy ilyen címke teljes szerzői kört és
   * bank-újraépítést kért. Szabály: egy nem-explain blokk címkéje megalapozott, ha UGYANABBAN a
   * fejezetben egy explain blokk ugyanezt a fogalmat megalapozottan tanítja — a fejezet példája
   * a fejezet szabályát gyakoroltatja. A #196 eredeti esete (más témájú fejezet, más címke)
   * változatlanul bukik: ott az explain sem alapozza meg a címkét.
   */
  const explainedInSection = new Map<number, Set<string>>();
  if (sectionOf) {
    blocks.forEach((block, blockIndex) => {
      // Kétirányú (run 4a4fb9f2, 2026-09-20): a példa-típusú fogalmat (idézete számsor) a fejezet
      // PÉLDÁJA alapozza meg, a bevezető explain nem tartalmazza a számokat — a fejezet bármely
      // megalapozott blokkja igazolja a fejezet többi címkéjét ugyanarra a fogalomra.
      const text = blockText(block);
      for (const id of idsOf(block)) {
        const concept = byId.get(id);
        if (!concept?.term?.trim() || !checkGrounding(text, concept)) continue;
        const section = sectionOf[blockIndex];
        if (!explainedInSection.has(section)) explainedInSection.set(section, new Set());
        explainedInSection.get(section)!.add(id);
      }
    });
  }

  blocks.forEach((block, blockIndex) => {
    const ids = idsOf(block);
    if (ids.length === 0) return;

    const text = blockText(block);
    for (const id of ids) {
      const concept = byId.get(id);
      // Ismeretlen id: azt a meglévő unknownIds-ág kezeli, itt nem duplázzuk.
      if (!concept) continue;
      // #196: `term` nélkül nincs mit összevetni a szöveggel. Ilyenkor a
      // fogalom kimarad a mérésből — sem nem buktat, sem nem igazol. Ez NEM
      // csendes átengedés: a `measurable` számláló jelzi, mekkora részt mértünk,
      // és a régi (term nélküli) sorok migrációval kapnak megnevezést.
      if (!concept.term || concept.term.trim() === "") continue;
      measurable += 1;
      const bySection = sectionOf !== undefined && explainedInSection.get(sectionOf[blockIndex])?.has(id);
      if (bySection || checkGrounding(text, concept)) {
        groundedIds.add(id);
      } else {
        ungrounded.push({
          blockIndex,
          ...(sectionOf !== undefined ? { sectionIdx: sectionOf[blockIndex] } : {}),
          kind: typeof block.kind === "string" ? block.kind : "?",
          conceptId: id,
          term: concept.term ?? id,
          excerpt: text.slice(0, 120),
        });
      }
    }
  });

  return { ok: ungrounded.length === 0, ungrounded, groundedIds: [...groundedIds], measurable };
}

export type StrippedAnimateLabel = { sectionIndex: number; blockIndex: number; conceptId: string; term: string };

/**
 * Spec 2026-09-19 — az animációs blokk kozmetika (#169), a címkéje nem taníthat.
 *
 * Mérve élesben (PDF-próbafutás 3ed5ca90, 3 szerzői kör után `gate:error`): a
 * folyamatábra feliratában „talajképződés" állt, a címkézett fogalom neve
 * „A talaj kialakulása" — szinonima, a szóegyezés téves pozitívja, és a teljes
 * lecke elbukott. Az animációs blokk címkéiből ezért determinisztikusan kikerül,
 * amit a blokk saját szövege nem támaszt alá; a címke nélkül maradó blokk eltűnik.
 * A tanító blokkok (explain/example/…) megalapozottságát ez NEM érinti — azok
 * továbbra is a kapun mérődnek.
 *
 * S3a-1b (docs/specs/2026-11-29-tgm-s3a1b-abrafolt-forrasra.md): `opts.sourceBoundIds` — az ilyen `sourceVisualId`-jú (a futás
 * leltárában szereplő tételhez kötött) blokk címkéi megmaradnak: a tétel oldalszámmal igazolt, a fejezet-fogalmat az ábrafolt
 * illesztője már mérte. Enélkül a forrás táblája eltűnne, és a fejezet pótló ábrát kapna a helyére. Opció nélkül a mai viselkedés.
 */
export function stripUngroundedAnimateLabels<L extends { sections: Array<{ blocks: Array<Record<string, unknown>> }> }>(
  lesson: L,
  concepts: MapConcept[],
  opts: { sourceBoundIds?: ReadonlySet<string> } = {},
): { lesson: L; stripped: StrippedAnimateLabel[] } {
  const byId = new Map(concepts.map((c) => [c.localId, c]));
  const stripped: StrippedAnimateLabel[] = [];
  const sections = lesson.sections.map((section, sectionIndex) => {
    const blocks = section.blocks.flatMap((block, blockIndex) => {
      if (block.kind !== "animate" || !Array.isArray(block.coversConceptIds)) return [block];
      if (typeof block.sourceVisualId === "string" && opts.sourceBoundIds?.has(block.sourceVisualId)) return [block];
      const text = blockText(block);
      const kept = (block.coversConceptIds as unknown[]).filter((id): id is string => {
        if (typeof id !== "string") return false;
        const concept = byId.get(id);
        // Unknown ids and term-less concepts are the coverage gate's business, not ours.
        if (!concept || !concept.term || concept.term.trim() === "") return true;
        if (checkGrounding(text, concept)) return true;
        stripped.push({ sectionIndex, blockIndex, conceptId: id, term: concept.term });
        return false;
      });
      if (kept.length === (block.coversConceptIds as unknown[]).length) return [block];
      return kept.length ? [{ ...block, coversConceptIds: kept }] : [];
    });
    return { ...section, blocks: blocks.length ? blocks : section.blocks };
  });
  return { lesson: stripped.length ? { ...lesson, sections } : lesson, stripped };
}
