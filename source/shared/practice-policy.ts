/**
 * TANANYAG-GYAKORLATI P1 (docs/specs/2026-11-26-tananyag-gyakorlati.md): közös mérce a tananyag gyakorlatiasságához.
 *
 * Tételenként egy elsődleges tanulói művelet:
 * - `alkalmazas` — a válaszhoz konkrét mondaton, adaton, helyzeten vagy példányon kell műveletet végezni (kiegészítés, kiválasztás,
 *   javítás, döntés, számolás, helyzethez illesztés);
 * - `fogalmi` — nevet, jelentést, szabályt, képletet idéz fel;
 * - `meta` — a feladatlap összeállítására, pontozására, feladattípusaira, vizsgaszerkezetére kérdez (ilyen nem kerülhet a leckébe);
 * - `bizonytalan` — a szövegből automatikusan nem dönthető (a nevezőben marad, az alkalmazási számlálót nem emeli).
 *
 * A modell saját `intent` címkéje NEM bizonyíték (a `fixQuizIntent` váltakozva tölti). Kvíznél a kérdés + opciók, nyílt feladatnál a
 * kérés + minta számít. A meta-minták determinisztikusak, kötelező negatív kontrollokkal (sportpontszám, geometriai pont, versenypontos
 * szöveges feladat). Tulajdonosi döntés (2026-11-26): bankonként KÜLÖN 60–75% igazolt alkalmazás, célérték kétharmad.
 */

export const PRACTICE_POLICY_VERSION = "2026-11-30.1";
export type PracticeKind = "alkalmazas" | "fogalmi" | "meta" | "bizonytalan";
export type PracticeVerdict = { kind: PracticeKind; reason: string; version: string };

const norm = (s: string) => s.normalize("NFC").toLocaleLowerCase("hu").replace(/\s+/g, " ").trim();

/** A feladatlap / vizsga szerkezetére utaló környezet (önmagában nem meta — kérdező résszel együtt az). */
const META_CONTEXT =
  /(feladatlap|feladatsor|feladatt[ií]pus|feladatfajt|javítási útmutató|értékelési útmutató|pontozási útmutató|javítókulcs|vizsgaszerkezet|felvételi|\ba feladatban\b|\bebben a feladatban\b|\bez a feladat\b|\ba feladat\b(?= (?:a|az|hány|mennyit))|\bezen a lapon\b|\ba lapon\b|tesztlap)/;
/** A kérdező rész: pontszám, típus, összetétel, sorrend, időkeret. */
const META_ASK =
  /(hány pont|pontot ér|pontszám|pont jár|maximális pont|összesen \d* ?pont|pontoz|mennyit ér|milyen (?:két |három |négy )?(?:feladat)?(?:típus|fajt)|melyik feladatt[ií]pus|szerepel|\bvannak\b|található|hányadik feladat|sorrendje|(?:^|[^\p{L}])felépítés|időkeret|hány perc|csoport)/u;
/** Közvetlen meta-alakok (környezet nélkül is). */
const META_DIRECT = /(feladatt[ií]pus|feladatfajt)\w* .*(pont|ér\b)|javítási útmutató szerint/;
/** Vizsga / feladatlap környezet — a „hány pontot ér” csak ezzel együtt meta (review #625: a sportpont tanítható tartalom). */
const EXAM = /(feladatlap|feladatsor|felvételi|vizsg(?!ált)|dolgozat|\bteszt|\bitem|javítási|értékelési|pontozási|\ba feladat\b|feladatban|feladatt[ií]pus)/;
/** Sport / játék pontszáma — tanítható tartalom, nem a feladatlap pontozása. */
const SPORT = /(kosár|labd|foci|futball|meccs|mérkőzés|gól|büntető|tenisz|játszmá|verseny|sport|dobó|dobott)/;
/** A feladatlap szerkezetére kérdező erős alak — konkrét adat (szám, idézet) mellett is meta (review #625). */
const META_STRUCT = /(feladatt[ií]pus|hány feladat|időkeret|hány perc|(?:^|[^\p{L}])felépítés|hányadik feladat)/u;
const POINT_OPTION = /^\d+(?:[,.]\d+)? ?pont/;
/** Pontszerzésre kérdez (nem a geometriai pontra): „hány pontot kap / ér”, „pont jár”, „pontot szerez”. */
// TG-P4b: lookbehind nélkül — a modul a P4b-vel a kliens csomagjába is bekerül (Safari < 16.4, tests/no-lookbehind-client.test.ts).
const SCORE_ASK = /(pontot (?:kap|ér|szerez|kaphat)|pont jár|hány pontot\b|mennyit ér|(?:^|[^\p{L}])ér(?![\p{L}]))/u;

/** Erős fogalmi (felidéző) alakok — a konkrét anyag (idézet) jelenléte sem teszi alkalmazássá: a jelentés felidézése fogalmi. */
const RECALL =
  /^(mit jelent|mi a jelentése|mi(?:t)? nevezünk|minek nevezzük|hogyan nevezzük|mi a neve|mi a (?:szabály|definíció|meghatározás)|melyik (?:meghatározás|definíció)|mi a különbség|melyik fogalom|melyik (?:képlet|műveletsor|szabály)\w* (?:adja|írja le|érvényes)|miért)|jelentése\b|nevezzük\b|képlete\b|definíció/;

/** Alkalmazási jelek: konkrét anyag (idézet, hiány, adat) vagy cselekvő ige. */
const APPLY_VERB =
  /(egészítsd ki|válaszd ki|javítsd|számold ki|számítsd ki|döntsd el|húzd|párosítsd|rendezd|melyik (?:mondat|alak|szó|változat|sortörés|elválasztás|helyzet|példa|írásmód)\w*|helyesen|helyes (?:alak|elválasztás|írásmód)|melyik helyes|illik|mekkora|mennyi|hány \w+ (?:lett|maradt|kell|van)|összesen|melyik a (?:helyes|jó)|hogyan változik)/;
const QUOTED = /[„"“*'‘][^„"“”*'’]{2,}[”"“*'’]/;
/** Kérdőszóval kezdődő, önálló (helyzet nélküli) kérdés — felidézés. */
const WH = /^(?:(?:legalább|legfeljebb|körülbelül) )?(mi\b|mit\b|mik\b|mire|mivel|miben|miből|mitől|minek|mikor|melyik|mely\b|milyen|hány\b|hányféle|hányszor|hol\b|honnan|hová|ki\b|kik\b|kinek|kiknek|kitől|kiből|kivel|hogyan|hogy mondod|meddig|merre|mennyi ideig|what|which|why|how|who|where|when)/;
/** Konkrét példány az opciókban (szám, művelet). */
const INSTANCE_OPTION = /\d|[+−×÷=<>]/;
const GAP = /_{3,}/;
const DIGIT = /\d/;

/**
 * GYAK-KVOTA-FELSO-JELZES (docs/specs/2026-11-30-gyak-kvota-felso-jelzes.md, tulajdonosi döntés 2026-11-30): a felidéző címkéjű
 * (`intent="recall"`) kvízkérdés CSAK akkor alkalmazás, ha a tanuló a tudását HASZNÁLJA — számol, dönt, átalakít, kiegészít egy
 * konkrét példát, vagy új példán azonosít. A kérdésben lévő szám, dátum, idézet, leírás („Találós kérdés: … Mi vagyok?”) vagy a
 * fogalmi mondat / tanult szólás hiányzó szava önmagában felidézés (a kiegészítés csak akkor alkalmazás, ha a tanuló új mondatba
 * választ alakot / szót, vagy számol) (mért: az élő leckék 248 recall-címkéjű „alkalmazása” jórészt ilyen).
 */
const RECALL_USE =
  /(javítsd|egészítsd ki (?:az? )?(?:új |következő |alábbi )?mondatot|számold ki|számítsd ki|számold össze|döntsd el|alakítsd át|írd át|fordítsd le|válaszd el|választod el|bontsd szótagokra|rendezd|melyik (?:mondat|alak|szó|változat|sortörés|elválasztás|helyzet|példa|írásmód)\w*(?! hiányzik| jelzi)|helyesen|helyes (?:alak|elválasztás|írásmód)|melyik helyes|melyik a (?:helyes|jó)|hány \w+ (?:lett|maradt)|mennyi lesz)/;
/** Számolás a kérdésben: két szám közti művelet, egyenlőség számmal, vagy művelet a hiánnyal („12 + ___ = 20”). A kötőjeles tartomány
 *  („5100–6371 km”, „1985-ös”), a kémiai képlet („CuSO4·5H2O”) és a szám nélküli betűképlet („□ − b = c”) nem számolás. */
/** Döntés / következtetés egy megadott esetről („Ha a gyökérszőr …, akkor mi igaz?”, „… mire következtethetsz?”, „Hány tagú … vársz?”).
 *  Csak címke nélküli / alkalmazó (`intent="apply"`) kérdésre: a felidéző címkéjű „Ha …, milyen sorrendben számolunk?” szabály-felidézés. */
const CASE = /^ha [^?]{12,}, (?:akkor )?(?:mi\b|mit\b|melyik|mely\b|hány|mire|milyen|hogyan|merre)|következtet|vársz\b|várható\b/;
const ARITH = /\d ?[+−×·÷] ?\d+(?![a-z])|\d - \d|\d ?=|= ?\d/;
/** Mennyiségre kérdez, és a kérdés maga adja a számoláshoz az adatokat (legalább két szám: „alapja 4 cm, magassága 2 cm. Mekkora a
 *  területe?”). Szám nélkül („Mekkora érték tartozik a chilei földrengéshez?”, „Hány sziklevele van…?”) adat-felidézés. */
const COMPUTE_ASK = /(mekkora|mennyi|hány\b|hányszor|hányad|hány \w+)/;
const computes = (t: string): boolean => COMPUTE_ASK.test(t) && (t.match(/\d+(?:[,.]\d+)?/g) ?? []).length >= 2;
/** Review #720 (Vercel): a leírt változás következménye („Az alap marad, a magasság a kétszeresére nő. Hogyan változik a terület?”)
 *  alkalmazás; az önálló „Hogyan változik lefelé haladva a hőmérséklet?” felidézés. */
const changeCase = (t: string): boolean => /hogyan változik/.test(t) && /[.!:]\s+\S/.test(t.replace(/\?.*$/, ""));
/** Review #720 (Codex): hiányos mondatba ugyanannak a szónak a megfelelő ALAKJÁT kell választani (pl. ment / megy / menni) —
 *  alakválasztás új mondatban = alkalmazás. Az opciók egy-egy szóalak, közös (legalább kétbetűs) kezdettel. */
const formChoice = (t: string, options: readonly string[]): boolean => {
  if (!GAP.test(t) || options.length < 2 || options.some((o) => !/^[\p{L}-]{2,20}$/u.test(o))) return false;
  const p = options[0].slice(0, 2);
  return options.every((o) => o.startsWith(p)) && new Set(options).size === options.length;
};

function classifyText(text: string, opts: { options?: string[]; format?: string; intent?: string } = {}): PracticeVerdict {
  const t = norm(text);
  const options = (opts.options ?? []).map(norm);
  const v = (kind: PracticeKind, reason: string): PracticeVerdict => ({ kind, reason, version: PRACTICE_POLICY_VERSION });

  // Leírt feladat típusának felismerése (pl. „… Melyik feladattípus ez?”): besorolás — fogalmi, nem a feladatlapra kérdez.
  if (/melyik (?:feladatt[ií]pus|ütközéstípus|típus) ez\??$/.test(t) && t.length > 60) return v("fogalmi", "leírt eset típusának besorolása");
  if (META_DIRECT.test(t)) return v("meta", "a feladatlap pontozására / feladattípusára kérdez");
  const exam = EXAM.test(t) && !SPORT.test(t);
  if (exam && /hány pontot ér/.test(t)) return v("meta", "a feladatlap pontozására kérdez");
  if (exam && /(feladatlap|feladatsor|felvételi|vizsg|dolgozat)/.test(t) && META_STRUCT.test(t)) return v("meta", "a feladatlap / vizsga szerkezetére kérdez");
  // Konkrét adatos szöveges feladat („6 doboz… ebben a feladatban”) nem a feladatlapra kérdez.
  const concrete = (t.match(/\d+/g) ?? []).length >= 2 && !/\bpont/.test(t);
  if (!concrete && !QUOTED.test(text) && META_CONTEXT.test(t) && META_ASK.test(t)) return v("meta", "a feladatlap / vizsga szerkezetére kérdez");
  if (!concrete && META_CONTEXT.test(t) && /\bpont/.test(t) && META_ASK.test(t)) return v("meta", "a feladatlap pontozására kérdez");
  // review #629: csak PONTSZERZÉSRE kérdezve (pontot kap / ér / jár / szerez) — a „Hány pont határoz meg egy egyenest?” geometria.
  if (options.length >= 2 && options.every((o) => POINT_OPTION.test(o)) && !DIGIT.test(t) && !SPORT.test(t) && SCORE_ASK.test(t)) return v("meta", "pontérték-opciók konkrét adat nélkül");

  // GYAK-KVOTA-FELSO-JELZES: a felidéző címkéjű kérdésnél csak a használat (számolás, döntés, átalakítás, kiegészítés, azonosítás új
  // példán) alkalmazás — a konkrét adat / idézet / leírt eset önmagában nem.
  if (opts.intent === "recall") {
    if (!RECALL.test(t) && (RECALL_USE.test(t) || ARITH.test(t) || computes(t) || changeCase(t) || formChoice(t, options))) return v("alkalmazas", "felidéző címkéjű, de a tanuló konkrét példán számol / dönt / átalakít / kiegészít / azonosít");
    return v("fogalmi", "felidéző címkéjű kérdés — a konkrét szám, dátum, idézet vagy leírás önmagában nem alkalmazás");
  }
  // Képlet / definíció hiányzó tagja: felidézés (review #625); egyéb hiányos szöveg kiegészítése alkalmazás.
  // review #625/2: az egyenlőségjel csak SZÁM NÉLKÜLI (szimbolikus) képletnél felidézés — a „12 + ___ = 20” konkrét számolás.
  const symbolicFormula = /=/.test(t) && !DIGIT.test(t.replace(/_{3,}/g, ""));
  if ((opts.format === "fillGap" || GAP.test(t)) && (symbolicFormula || /képlet|nevezzük|jelent|definíció|meghatároz/.test(t))) return v("fogalmi", "képlet / definíció hiányzó tagjának felidézése");
  if (opts.format === "fillGap" || GAP.test(t)) return v("alkalmazas", "kiegészítés konkrét szövegben");
  if (RECALL.test(t)) return v("fogalmi", "jelentés / név / szabály felidézése");
  // review #625: a formátum (number / oddOneOut) önmagában nem bizonyíték — a szöveg dönt.
  if (APPLY_VERB.test(t)) return v("alkalmazas", "konkrét anyagon végzett művelet");
  if (QUOTED.test(text) || (DIGIT.test(t) && /\?/.test(t))) return v("alkalmazas", "konkrét anyagra (idézet / adat) épülő kérdés");
  // Helyzet + kérdés: a kérdés előtt legalább egy teljes, 4+ szavas mondat írja le az esetet → a tanuló a tudását a helyzetre alkalmazza.
  const sentences = t.replace(/([.!?:])\s+/g, "$1\n").split("\n").filter(Boolean);
  if (sentences.length >= 2 && sentences.slice(0, -1).some((s) => s.split(" ").length >= 4)) return v("alkalmazas", "leírt helyzetre alkalmazott tudás");
  const after = t.split(/:\s+/)[1];
  if (after && after.split(" ").length >= 3) return v("alkalmazas", "a kérdés konkrét szövegrészletre vonatkozik");
  if (/^(melyik|mely)/.test(t) && options.length >= 2 && options.filter((o) => INSTANCE_OPTION.test(o)).length >= Math.ceil(options.length / 2)) return v("alkalmazas", "konkrét példányok közül választ");
  if (CASE.test(t)) return v("alkalmazas", "megadott esetről dönt / következtet");
  if (WH.test(t)) return v("fogalmi", "helyzet nélküli kérdőszavas kérdés (felidézés)");
  return v("bizonytalan", "a szövegből nem dönthető el");
}

export function classifyQuizItem(item: { question: string; options?: string[]; format?: string; intent?: string }): PracticeVerdict {
  return classifyText(item.question, { options: item.options, format: item.format, intent: item.intent });
}

/**
 * TG-P4a (docs/specs/2026-11-26-tananyag-gyakorlati-p4a-vegrehajtas.md): a bankcsomag elfogadásának meta-kapuja — a feladatlapra /
 * felvételire kérdező tétel (pontozás, feladattípus, felépítés) javító fordulót kap. Csak a modell kimenetére (gyártás); a mentett
 * leckék olvasását nem érinti.
 */
export function practiceMetaProblems(packet: { quiz?: Array<{ id?: string; question: string; options?: string[]; format?: string }>; tasks?: Array<{ id?: string; q: string; sample?: string }> }): string[] {
  const fix = "a feladatlapra / pontozásra / feladattípusra kérdez — cseréld a tanított tartalomra vonatkozó gyakorlati tételre (pl. konkrét mondaton / adaton döntés, kiegészítés, javítás)";
  return [
    // review #629: `<tételazonosító>: …` — a `repairPermissions` (célzott csere) ÉS a `salvagePacket` (tartalékos kivétel) is a tételhez
    // köti; azonosító nélkül a `quiz.N` / `tasks.N` útvonal (csak a célzott csere ismeri).
    ...(packet.quiz ?? []).flatMap((it, i) => (classifyQuizItem(it).kind === "meta" ? [`${it.id ?? `quiz.${i}`}: ${fix}`] : [])),
    ...(packet.tasks ?? []).flatMap((t, i) => (classifyOpenTask(t).kind === "meta" ? [`${t.id ?? `tasks.${i}`}: ${fix}`] : [])),
  ];
}

export function classifyOpenTask(task: { q: string; sample?: string }): PracticeVerdict {
  const r = classifyText(task.q);
  // review #629: a tanuló válaszának pontozása („… Hány pontot kap?”, minta: „1 pont”) nyílt feladatként is meta.
  const qn = norm(task.q);
  if (task.sample && POINT_OPTION.test(norm(task.sample)) && SCORE_ASK.test(qn) && !SPORT.test(qn)) return { ...r, kind: "meta", reason: "a tanuló válaszának pontozására kérdez" };
  if (r.kind !== "bizonytalan" || !task.sample) return r;
  // A minta konkrét alakot ad (pl. elválasztott szó, szám) — a kérés önmagában nem döntött.
  return DIGIT.test(task.sample) || /-/.test(task.sample) ? { ...r, kind: "alkalmazas", reason: "a minta konkrét alakot / adatot kér" } : r;
}

/**
 * A tulajdonosi döntés szerinti cél egy `n` tételes bankra, ha `pairs` kötelező fejezet–fogalom pár mindegyikéhez felidéző tétel kell:
 * alsó határ ceil(0,60·n), felső floor(0,75·n), célérték kerekített kétharmad; legfeljebb n − pairs lehet alkalmazó — ha ez az alsó
 * határ alatt van, az eredmény „fogalompár által korlátozott”.
 */
export function practiceTarget(n: number, pairs: number): { lower: number; upper: number; goal: number; max: number; limited: boolean } {
  const lower = Math.ceil(0.6 * n), upper = Math.floor(0.75 * n), max = Math.max(0, n - pairs);
  return { lower, upper, goal: Math.min(Math.round((2 * n) / 3), max), max, limited: max < lower };
}

/**
 * TG-P4b kapcsoló: `STUDIO_PRACTICE_QUOTA=on` mellett kéri és ellenőrzi a gyártás a csomagkvótát (alapból KI → a gyártás változatlan;
 * élesítés a deploy után, a többi Stúdió-kapcsolóhoz hasonlóan).
 */
export const practiceQuotaEnabled = (env: NodeJS.ProcessEnv = process.env) => env.STUDIO_PRACTICE_QUOTA === "on";

/** TG-P4b: a csomag (vagy bank) gyakorlati sávja — korlátozott kvízcsomagnál (N − C < 60%) a fogalompár-maximum a cél. */
type QuotaBand = { min: number; max: number; goal: number };
export function practiceQuota(quizN: number, pairs: number, taskN: number): { quiz: QuotaBand; tasks: QuotaBand } {
  // review #631: a felső határ a fogalompár-maximumnál (N − C) sem lehet nagyobb; min ≤ max; a cél (kétharmad) a sávba szorítva.
  const band = (x: ReturnType<typeof practiceTarget>): QuotaBand => {
    const max = Math.min(x.upper, x.max), min = Math.min(x.lower, max);
    return { min, max, goal: Math.min(max, Math.max(min, x.goal)) };
  };
  return { quiz: band(practiceTarget(quizN, pairs)), tasks: band(practiceTarget(taskN, 0)) };
}

/** TG-P4b: a bankcsomag-szerződés számszerű gyakorlati sora (a program ugyanezt méri a `practiceQuotaProblems`-szel). */
export function practiceQuotaLine(quizN: number, pairs: number, taskN: number): string {
  const { quiz, tasks } = practiceQuota(quizN, pairs, taskN);
  return `GYAKORLATI ARÁNY (a program méri; a nem egyértelmű tétel nem számít): quiz: legalább ${quiz.min}, legfeljebb ${quiz.max} igazolt alkalmazás (cél: ${quiz.goal}) (konkrét példán döntés, kiegészítés, számolás, javítás) a ${quizN} tételből, a többi a fejezet fogalmainak felidézése; tasks: legalább ${tasks.min}, legfeljebb ${tasks.max} alkalmazó feladat (cél: ${tasks.goal}) a ${taskN}-ból; azaz legalább ${quizN - quiz.max} kvízkérdés és ${taskN - tasks.max} feladat tiszta fogalmi felidézés (GYAK-KVOTA-KOLTSEG) — alkalmazás az, amelyben a tanuló számol, dönt, átalakít, kiegészít egy konkrét példát vagy új példán azonosít; a felidéző (intent="recall") kérdés konkrét adattal, idézettel is felidézés marad (pl. „Mit jelent…?”, „Mi a különbség…?”, „Melyik évben…?”). A felső határ célérték: 85% fölött javító kör, alatta csak jelzés.`;
}

/**
 * GYAK-KVOTA-FELSO-JELZES (tulajdonosi döntés 2026-11-30): a sáv felső határának túllépése csak 85% fölött blokkoló (egy célzott
 * javító kör, QUOTA_OVER_REPAIR_ROUNDS); 75–85% (illetve a fogalompár-maximum fölött, de ≤ 85%) nem blokkoló jelzés. Egész
 * aritmetika (100·a > 85·n): a lebegőpontos 0,85·n egész n-nél a határ alá csúszhat.
 */
export const PRACTICE_QUOTA_HARD_PERCENT = 85;
export const practiceQuotaHardOver = (n: number, a: number): boolean => 100 * a > PRACTICE_QUOTA_HARD_PERCENT * n;

/** TG-P4b: csomagszintű kvóta-ellenőrzés a gyártáskor — kevés (60% alatt) vagy 85% fölötti alkalmazás javító kört kap. */
export function practiceQuotaProblems(packet: { quiz?: Array<{ question: string; options?: string[]; format?: string; intent?: string }>; tasks?: Array<{ q: string; sample?: string }> }, pairs: number): string[] {
  const quiz = packet.quiz ?? [], tasks = packet.tasks ?? [];
  const quota = practiceQuota(quiz.length, pairs, tasks.length);
  const check = (bank: "quiz" | "tasks", n: number, a: number, r: { min: number; max: number }): string[] =>
    a < r.min ? [`${bank}: ${n} tételből ${a} igazolt alkalmazás; legalább ${r.min} kell — cserélj fogalmi felidézést konkrét példán végzett döntésre, kiegészítésre, számolásra vagy javításra (a fejezet fogalmait így is fedd le)`]
    : a > r.max && practiceQuotaHardOver(n, a) ? [`${bank}: ${n} tételből ${a} igazolt alkalmazás; legfeljebb ${r.max} lehet — a fejezet fogalmainak felidézésére is kell hely (${PRACTICE_QUOTA_HARD_PERCENT}% fölött)`] : [];
  return [
    ...check("quiz", quiz.length, quiz.filter((it) => classifyQuizItem(it).kind === "alkalmazas").length, quota.quiz),
    ...check("tasks", tasks.length, tasks.filter((t) => classifyOpenTask(t).kind === "alkalmazas").length, quota.tasks),
  ];
}

/**
 * GYAK-KVOTA-FELSO-JELZES: a sáv felső határa feletti, de legfeljebb 85%-os bank nem blokkoló jelzése (telemetria / Render-napló;
 * a kiadott lecke `practice_high` minőségi jelzése a `finalPracticeReport`-ból). Szándékosan NEM `isPracticeQuotaProblem` alakú.
 */
export function practiceQuotaFindings(packet: { quiz?: Array<{ question: string; options?: string[]; format?: string; intent?: string }>; tasks?: Array<{ q: string; sample?: string }> }, pairs: number): string[] {
  const quiz = packet.quiz ?? [], tasks = packet.tasks ?? [];
  const quota = practiceQuota(quiz.length, pairs, tasks.length);
  const note = (bank: "quiz" | "tasks", n: number, a: number, max: number): string[] =>
    a > max && !practiceQuotaHardOver(n, a) ? [`${bank}: ${a}/${n} alkalmazás (${Math.round((100 * a) / n)}%) a ${max} célhatár felett — nem blokkoló jelzés (javító kör csak ${PRACTICE_QUOTA_HARD_PERCENT}% fölött)`] : [];
  return [
    ...note("quiz", quiz.length, quiz.filter((it) => classifyQuizItem(it).kind === "alkalmazas").length, quota.quiz.max),
    ...note("tasks", tasks.length, tasks.filter((t) => classifyOpenTask(t).kind === "alkalmazas").length, quota.tasks.max),
  ];
}

/**
 * P7C-ARANYJAVITAS: kvóta ALATTI (régi) csomagnál a célhoz hiányzó számú fogalmi tételre tétel-szintű cserekérés (`<id>: …` — a
 * `repairPermissions` célzott cserét ad rá). Fogalmanként legalább egy felidéző (fogalmi) tétel marad; a kvótán belüli / feletti bank üres.
 */
type RatioItem = { id?: string; coversConceptIds?: readonly string[]; intent?: string };
export function practiceRatioRepairIssues(
  packet: { quiz?: Array<RatioItem & { question: string; options?: string[]; format?: string }>; tasks?: Array<RatioItem & { q: string; sample?: string }> },
  conceptIds: readonly string[],
): string[] {
  const quiz = packet.quiz ?? [], tasks = packet.tasks ?? [];
  const quota = practiceQuota(quiz.length, conceptIds.length, tasks.length);
  const pick = <T extends RatioItem>(items: readonly T[], kindOf: (it: T) => PracticeKind, band: { min: number; goal: number }, fix: string): string[] => {
    const kinds = items.map(kindOf);
    // Review #649 (Vercel): a meta-tétel a célzott meta-cserében gyakorlatira cserélődik — előre alkalmazásnak számít.
    const have = kinds.filter((k) => k === "alkalmazas" || k === "meta").length;
    // Csak a sáv ALATTI bank kap cserét (a sávon belüli / feletti tűrt); a cél a sáv célértéke.
    if (have >= band.min) return [];
    const need = band.goal - have;
    // Fogalmanként a felidéző tételek száma — az utolsó felidéző marad (fogalompár-kötelem).
    const left = new Map<string, number>();
    items.forEach((it, i) => { if (kinds[i] === "fogalmi") for (const c of it.coversConceptIds ?? []) left.set(c, (left.get(c) ?? 0) + 1); });
    // Review #649 (Codex): fogalmanként a kötelező `intent="recall"` címkéjű tétel is marad (lesson-experience recall-pár szabály).
    const recallLeft = new Map<string, number>();
    items.forEach((it) => { if (it.intent === "recall") for (const c of it.coversConceptIds ?? []) recallLeft.set(c, (recallLeft.get(c) ?? 0) + 1); });
    const out: string[] = [];
    // Előbb a fogalmi (a kötelemmel), aztán a nem egyértelmű (bizonytalan) tételek — a már alkalmazó tétel sosem.
    for (const want of ["fogalmi", "bizonytalan"] as const) items.forEach((it, i) => {
      if (out.length >= need || kinds[i] !== want || !it.id) return;
      const cs = it.coversConceptIds ?? [];
      if (it.intent === "recall") {
        if (cs.some((c) => (recallLeft.get(c) ?? 0) <= 1)) return;
        for (const c of cs) recallLeft.set(c, (recallLeft.get(c) ?? 0) - 1);
      }
      if (want === "fogalmi") {
        if (cs.some((c) => (left.get(c) ?? 0) <= 1)) return;
        for (const c of cs) left.set(c, (left.get(c) ?? 0) - 1);
      }
      out.push(`${it.id}: ${fix}`);
    });
    return out;
  };
  const fix = "fogalmi felidézés — a gyakorlati arányhoz alakítsd át UGYANARRA a fogalomra vonatkozó, konkrét példán végzett alkalmazó tétellé (döntés egy adott mondatról / adatról / helyzetről, kiegészítés, javítás, számolás)";
  return [
    ...pick(quiz, (it) => classifyQuizItem(it).kind, quota.quiz, fix),
    ...pick(tasks, (t) => classifyOpenTask(t).kind, quota.tasks, fix),
  ];
}

export type BankAudit = {
  total: number;
  counts: Record<PracticeKind, number>;
  ratio: number;
  target: ReturnType<typeof practiceTarget>;
  /** `meta` — van meta-tétel; `teljesul` — az alkalmazás a [alsó, felső] sávban (korlátnál a maximum); `alacsony` — alatta;
   *  `magas` — a felső (75%) határ fölött: a szükséges fogalmi tudás hiányzik (review #625). */
  status: "meta" | "teljesul" | "alacsony" | "magas" | "ures";
  items: Array<{ id: string; kind: PracticeKind; reason: string }>;
};

type ExperienceLike = {
  quiz: Array<{ id?: string; question: string; options?: string[]; format?: string; intent?: string; sectionIndex?: number; coversConceptIds?: string[] }>;
  tasks: Array<{ id?: string; q: string; sample?: string; sectionIndex?: number; coversConceptIds?: string[] }>;
  bankPlan?: { units?: Array<{ sectionIndex: number; conceptIds: string[] }> };
};

function bank(items: Array<{ id: string; verdict: PracticeVerdict }>, pairs: number): BankAudit {
  const counts: Record<PracticeKind, number> = { alkalmazas: 0, fogalmi: 0, meta: 0, bizonytalan: 0 };
  for (const it of items) counts[it.verdict.kind]++;
  const total = items.length, target = practiceTarget(total, pairs);
  // Review #633: ugyanaz a sáv, mint a csomagkvótáé — a felső határ a fogalompár-maximumnál (N − C) sem nagyobb, min ≤ max
  // (korlátozott banknál mindkettő a maximum; review #625/2).
  const hi = Math.min(target.upper, target.max), lo = Math.min(target.lower, hi);
  const status = total === 0 ? "ures" : counts.meta > 0 ? "meta" : counts.alkalmazas < lo ? "alacsony"
    : counts.alkalmazas > hi ? "magas" : "teljesul";
  return {
    total, counts, ratio: total ? Math.round((1000 * counts.alkalmazas) / total) / 1000 : 0, target, status,
    items: items.map((i) => ({ id: i.id, kind: i.verdict.kind, reason: i.verdict.reason })),
  };
}

/** Csak olvasó audit: a lecke kvíz- és nyílt bankja külön (egy összevont átlag nem fedheti el egy túl lexikális bankot). */
export function auditExperience(e: ExperienceLike): { version: string; quiz: BankAudit; tasks: BankAudit } {
  const pairs = e.bankPlan?.units
    ? e.bankPlan.units.reduce((s, u) => s + u.conceptIds.length, 0)
    : new Set(e.quiz.flatMap((x) => (x.coversConceptIds ?? []).map((c) => `${x.sectionIndex ?? 0}:${c}`))).size;
  return {
    version: PRACTICE_POLICY_VERSION,
    quiz: bank(e.quiz.map((x, i) => ({ id: x.id ?? `quiz[${i}]`, verdict: classifyQuizItem(x) })), pairs),
    tasks: bank(e.tasks.map((x, i) => ({ id: x.id ?? `tasks[${i}]`, verdict: classifyOpenTask(x) })), 0),
  };
}

/** TG-P4c: a végleges bank rövid jelentése (a job kimenetébe; tételazonosító-lista nélkül). */
export type PracticeBankReport = Pick<BankAudit, "total" | "counts" | "status"> & { lower: number; upper: number; limited: boolean };
export type FinalPracticeReport = {
  report: { version: string; quiz: PracticeBankReport; tasks: PracticeBankReport };
  /** Látható minőségi jelzések (`qualityNotes`): sáv alatt / felett, fogalompár által korlátozott bank (tájékoztató). */
  notes: Array<{ reason: "practice_low" | "practice_high" | "practice_limited"; note: string }>;
  /** A végleges bankba került meta-tételek (`<azonosító>: <ok>`) — a kapcsoló mellett a végkapu ezen megáll. */
  metaProblems: string[];
};

/**
 * TG-P4c: a VÉGLEGES (tartalékos kivétel, vakellenőrzés, lektori javítás és összeillesztés utáni) bank mérése — a csomagkapu (P4a/P4b)
 * az átvételt kapuzza, ez a kiadott leckét. Bankonként külön (a nyílt bank aránya külön teljesítendő).
 */
export function finalPracticeReport(e: ExperienceLike | null | undefined): FinalPracticeReport | null {
  if (!e) return null;
  const audit = auditExperience(e);
  const short = (b: BankAudit): PracticeBankReport => {
    const hi = Math.min(b.target.upper, b.target.max);
    return { total: b.total, counts: b.counts, status: b.status, lower: Math.min(b.target.lower, hi), upper: hi, limited: b.target.limited };
  };
  const notes: FinalPracticeReport["notes"] = [];
  for (const [label, b] of [["kvíz", audit.quiz], ["nyílt feladat", audit.tasks]] as const) {
    const { lower, upper } = short(b);
    const pct = b.total ? Math.round((100 * b.counts.alkalmazas) / b.total) : 0;
    if (b.status === "alacsony") notes.push({ reason: "practice_low", note: `A ${label}bankban ${b.counts.alkalmazas}/${b.total} (${pct}%) igazolt alkalmazás — a cél ${b.target.limited ? `a fogalompár-maximum (${b.target.max})` : `${lower}–${upper}`}.` });
    else if (b.status === "magas") notes.push({ reason: "practice_high", note: `A ${label}bankban ${b.counts.alkalmazas}/${b.total} (${pct}%) alkalmazás — a fogalmi felidézésre kevés hely maradt (legfeljebb ${upper}).` });
    else if (b.status === "teljesul" && b.target.limited) notes.push({ reason: "practice_limited", note: `A ${label}bank fogalompár által korlátozott: ${b.counts.alkalmazas}/${b.total} alkalmazás az elérhető maximum (a 60% a kötelező fogalompárok mellett nem érhető el).` });
  }
  const metaProblems = [...audit.quiz.items, ...audit.tasks.items].filter((i) => i.kind === "meta").map((i) => `${i.id}: ${i.reason} — a kiadott bankban nem lehet a feladatlapra / pontozásra kérdező tétel`);
  return { report: { version: audit.version, quiz: short(audit.quiz), tasks: short(audit.tasks) }, notes, metaProblems };
}

/**
 * GYAK-KVOTA-KOLTSEG (docs/specs/2026-11-30-gyak-kvota-koltseg.md): a kvóta-hiba tétel-szintű javítási terve. Sáv FELETT a célig
 * felesleges alkalmazó tétel kap felidézési cserét — előbb a felidéző címkéjű (`intent="recall"`), de konkrét adatos kvízkérdés;
 * fogalmanként marad alkalmazó tétel (a kvízben az `intent="apply"` címkéjű is). Sáv ALATT a P7C célzott cseréje
 * (`practiceRatioRepairIssues`). Sávon belül üres. Mért ok: a csomagszintű kvóta-hiba eddig teljes újragyártást kért (élő 11-27…11-29:
 * a 187 bukott csomagkísérletből 174 csak kvóta).
 */
export function practiceQuotaRepairIssues(
  packet: { quiz?: Array<RatioItem & { question: string; options?: string[]; format?: string }>; tasks?: Array<RatioItem & { q: string; sample?: string }> },
  conceptIds: readonly string[],
): string[] {
  const quiz = packet.quiz ?? [], tasks = packet.tasks ?? [];
  const quota = practiceQuota(quiz.length, conceptIds.length, tasks.length);
  const over = <T extends RatioItem>(items: readonly T[], kindOf: (it: T) => PracticeKind, band: { max: number; goal: number }, quizBank: boolean): string[] => {
    const kinds = items.map(kindOf);
    const have = kinds.filter((k) => k === "alkalmazas").length;
    // GYAK-KVOTA-FELSO-JELZES: csak a 85% fölötti (blokkoló) túllépés kap cserét; a 75–85% jelzés.
    if (have <= band.max || !practiceQuotaHardOver(items.length, have)) return [];
    const need = have - band.goal;
    // Fogalmanként az alkalmazó tételek (kvízben az `intent="apply"` címkéjűek külön is) — az utolsó marad.
    const applyLeft = new Map<string, number>(), applyIntentLeft = new Map<string, number>();
    items.forEach((it, i) => {
      for (const c of it.coversConceptIds ?? []) {
        if (kinds[i] === "alkalmazas") applyLeft.set(c, (applyLeft.get(c) ?? 0) + 1);
        if (it.intent === "apply") applyIntentLeft.set(c, (applyIntentLeft.get(c) ?? 0) + 1);
      }
    });
    const fix = `gyakorlati arány — a sávnál több alkalmazás: alakítsd át UGYANARRA a fogalomra vonatkozó fogalmi felidézéssé (konkrét szám, idézet, leírt helyzet NÉLKÜL, pl. „Mit jelent…?”, „Mi a különbség…?”, „Miért…?”)${quizBank ? `, intent="recall"` : ""}`;
    const out: string[] = [];
    const order = items.map((it, i) => i).sort((a, b) => Number(items[a].intent === "apply") - Number(items[b].intent === "apply"));
    for (const i of order) {
      const it = items[i];
      if (out.length >= need || kinds[i] !== "alkalmazas" || !it.id) continue;
      const cs = it.coversConceptIds ?? [];
      if (cs.some((c) => (applyLeft.get(c) ?? 0) <= 1)) continue;
      if (it.intent === "apply" && cs.some((c) => (applyIntentLeft.get(c) ?? 0) <= 1)) continue;
      for (const c of cs) {
        applyLeft.set(c, (applyLeft.get(c) ?? 0) - 1);
        if (it.intent === "apply") applyIntentLeft.set(c, (applyIntentLeft.get(c) ?? 0) - 1);
      }
      out.push(`${it.id}: ${fix}`);
    }
    return out;
  };
  return [
    ...over(quiz, (it) => classifyQuizItem(it).kind, quota.quiz, true),
    ...over(tasks, (t) => classifyOpenTask(t).kind, quota.tasks, false),
    ...practiceRatioRepairIssues(packet, conceptIds),
  ];
}

/**
 * GYAK-KVOTA-KOLTSEG: a validátor hibalistájában a csomagszintű kvóta-sor helyére az adott bank tétel-szintű cseréi kerülnek (a
 * `repairPermissions` így célzott JAVÍTÁSI MÓD-ot ad). Ha egy bankban nem jelölhető ki tétel, annak csomagszintű sora marad.
 */
export function targetedQuotaIssues(
  issues: readonly string[],
  packet: { quiz?: Array<RatioItem & { question: string; options?: string[]; format?: string }>; tasks?: Array<RatioItem & { q: string; sample?: string }> },
  conceptIds: readonly string[],
): string[] {
  const quota = issues.filter(isPracticeQuotaProblem);
  if (!quota.length) return [...issues];
  const targets = practiceQuotaRepairIssues(packet, conceptIds);
  const out = issues.filter((i) => !isPracticeQuotaProblem(i));
  for (const q of quota) {
    const ids = new Set(((q.startsWith("quiz:") ? packet.quiz : packet.tasks) ?? []).map((it) => it.id));
    const own = targets.filter((t) => ids.has(t.slice(0, t.indexOf(": "))) && !out.includes(t));
    out.push(...(own.length ? own : [q]));
  }
  return out;
}

/** GYAK-KVOTA-KOLTSEG: a hibalista CSAK a felső határ túllépése (legfeljebb egy célzott kört kap, utána nyitott lelet). */
export const isPracticeQuotaOverOnly = (issues: readonly string[]): boolean =>
  issues.length > 0 && issues.every((i) => isPracticeQuotaProblem(i) && /; legfeljebb \d+ lehet/u.test(i));

/** Élő hiba d241d7fa: a `practiceQuotaProblems` sora (csomagszintű arányhiány) — az utolsó kísérletnél nem állít meg, jelzés lesz. */
export const isPracticeQuotaProblem = (issue: string): boolean => /^(?:quiz|tasks): \d+ tételből \d+ igazolt alkalmazás; /u.test(issue);
