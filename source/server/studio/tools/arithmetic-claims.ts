/**
 * Eszköz (2026-09-20): a bank szövegeiben szereplő ARITMETIKAI ÁLLÍTÁSOK gépi ellenőrzése.
 *
 * Mérve négy futásban (quiz.10 „154 · 8 = 1238", quiz.16 „12 · 2 = 48", quiz.60 „194·5 = 970",
 * tasks.24 lépéssor): az olcsó bankmodell hibás részszámításokat ír a magyarázatba vagy a
 * mintába, a lektor ezeket egyenként blokkolja, és minden ilyen egy javító kört ér. Egy
 * „a op b = c" alakú állítás determinisztikusan ellenőrizhető; ami hamis, az a csomag-
 * ellenőrzésben bukik, a lektor előtt. Csak egész és tizedes számokkal, + − · : műveletekkel,
 * balról jobbra több tagú kifejezésre is (szorzás/osztás elsőbbségével). Zárójeles kifejezést
 * nem értékel (nem állít róla semmit).
 */

import { ATOM, NUM, OPS, SIGN, evaluateExpression } from "../../../shared/arithmetic-expression";
import { referenceValueProblems, type TypedAnswer } from "../../../shared/answer-value";
import { fractionOperationClaims } from "./fraction-operation-claims";

// Spec 2026-09-29 (egy-helyes-valasz): a kiértékelő a `shared/arithmetic-expression.ts`-be költözött (a kliens és a
// `shared/single-choice-check.ts` is használja); itt változatlanul újraexportálva.
export { evaluateExpression };

/**
 * P-029 S4a (spec 2026-11-18-tananyag-gyartas-minoseg 3.4, mérve szintetikus bemenettel): a felső indexes és a `^` kitevő
 * („49 = 7²”, „168 = 2³ · 3 · 7”, „2^3 = 8”) a tag része — a kiértékelő a kitevőt eddig eldobta, és a „49 = 7” olvasatot
 * hamisnak vette. A kitevő hatványként értékelődik (a valódi hiba — „49 = 6²”, „2³ = 9” — így is felismerhető marad).
 */
const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const POWER = `(?:\\s*\\^\\s*\\d{1,2}|[${SUPERSCRIPT}]{1,2})`;
const POWER_ATOM = `(?:${ATOM})${POWER}?`;
const POWER_EXPR = `(?:${SIGN}(?=\\d))?(?:${POWER_ATOM})(?:\\s*[${OPS}]\\s*(?:${POWER_ATOM}))*`;
/** Egyenlőség-LÁNC: `a op b = c op d = e` — a tanulói lépéssor („40 – 18 + 4 = 22 + 4 = 26") is ilyen. */
const CHAIN = new RegExp(`(${POWER_EXPR})((?:\\s*=\\s*${POWER_EXPR})+)(?!\\d|[.,]\\d)`, "g");
const POWER_TERM = new RegExp(`(${NUM})${POWER}`, "g");
/** Explicit multiplication by 100 in a term („10 / 200 · 100”, „100 · 10 / 200”) — the percent-calculation notation. */
function times100(term: string): boolean {
  // CHAIN already validated the term. Keep grouped digits together and require a standalone
  // factor, never a divisor (1 / 100 * 2), exponent, power base or part of 100 000.
  const compact = term.replace(/\s/g, "");
  return /^(?:[-−–]?100[·×*])|[·×*]100(?=$|[·×*:÷/])/u.test(compact);
}

const INTEGER = String.raw`(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)`;
const MODULO_LEFT = new RegExp(`(?<!\\d)(${INTEGER})(\\s*)%$`);
const MODULO_RIGHT = new RegExp(`^${INTEGER}$`);

function moduloInteger(token: string): number | null {
  const value = Number(token.replace(/\s/g, ""));
  return Number.isSafeInteger(value) ? value : null;
}

const PLAIN_NUMBER = new RegExp(`^${SIGN}?\\s*${NUM}$`);

/** Written decimal places of a lone number term („2,16” → 2, „3” → 0); null when the term is an expression. */
function writtenDecimals(term: string): number | null {
  const t = term.trim();
  if (!PLAIN_NUMBER.test(t)) return null;
  return t.match(/[.,](\d+)$/)?.[1].length ?? 0;
}

/**
 * Owner decision 2026-12-06 (P-029-S4A-SZAZALEK-HAMIS, round 2; measured: 22 rounded-result flags in 507 percent lines): a rounded
 * „=” result is accepted when it matches the exact value at its WRITTEN number of decimals („15 / 695 · 100 = 2,16%”, „1/3 = 0,33”).
 * Integer results (0 written decimals) stay strict — rounding to whole units would hide real errors („45 : 12 = 3”).
 */
function matchesAtWrittenDecimals(exact: number, written: number, decimals: number | null): boolean {
  return decimals !== null && decimals > 0 && Math.abs(exact - written) <= 0.5 * 10 ** -decimals + 1e-9;
}

/**
 * ARITM-MODULO-HAMIS (measured: 19 false flags, programming lessons „0 % 2 = 0, 1 % 2 = 1”): `%` is not an operator of the shared
 * evaluator, so the chain started AFTER it („2 = 0 (helyesen: 2)”). Returns the integer left operand when the chain start is the right
 * operand of an unambiguous integer modulo: a lone integer before `%` (no operator, bracket, letter or digit group before it) and
 * symmetric spacing around `%` („7 % 3”, code-style „7%3”). Any other `%` right before a chain is mid-expression (null).
 */
function moduloLeftOperand(prefix: string, gapAfter: string): number | null {
  const mod = prefix.match(MODULO_LEFT);
  if (!mod || (mod[2].length > 0) !== (gapAfter.length > 0)) return null;
  const before = prefix.slice(0, prefix.length - mod[0].length);
  if (/[\d.,\p{L}_)\]]$/u.test(before)) return null;
  if (/\d$/.test(before.trimEnd())) return null;
  if (new RegExp(`[${OPS}=%()[\\]]$`).test(before.trimEnd())) return null;
  return moduloInteger(mod[1]);
}

/**
 * A kitevős tagok helyére az értékük („7²” → „49”); null, ha egy hatvány nem ábrázolható a kiértékelő tizedes alakjában. Review
 * #709: a kis érték (`0,01^4` → `1e-8`) exponenciális szövege „1 − 8”-ként olvasódna, a kerekítés pedig nullát adna — kihagyjuk.
 */
function resolvePowers(expr: string): string | null {
  let exact = true;
  const out = expr.replace(POWER_TERM, (whole: string, base: string) => {
    const expText = whole.slice(base.length).replace(/[\s^]/g, "");
    const exponent = Number([...expText].map((c) => (SUPERSCRIPT.includes(c) ? String(SUPERSCRIPT.indexOf(c)) : c)).join(""));
    const value = Number(base.replace(/[ \u00a0\u202f]/g, "").replace(",", ".")) ** exponent;
    const decimal = String(value);
    if (!Number.isFinite(value) || Math.abs(value) > 1e15 || /e/i.test(decimal)) { exact = false; return whole; }
    return decimal;
  });
  return exact ? out : null;
}

/** Egy lánctag értéke a kitevők feloldása után (a közös kiértékelő a kitevőt nem ismeri). */
function evaluateTerm(expr: string): number | null {
  const resolved = resolvePowers(expr);
  return resolved === null ? null : evaluateExpression(resolved);
}

/**
 * Every false equality in the text, as "bal = jobb (helyesen: x)". Mérve (regressziós futás
 * 94a5ccf9): a „40 – 2 · 9 + 4 = 40 – 18 + 4 = 22 + 4 = 26" tanulói lépéssort a páronkénti
 * olvasat („40 – 18 + 4 = 22") hamisnak vette és négy kísérlet után megölte a csomagot. A lánc
 * minden tagját kiértékeljük; csak akkor hiba, ha két SZOMSZÉDOS, kiértékelhető tag értéke eltér.
 */
export function falseArithmeticClaims(text: string): string[] {
  const problems: string[] = [];
  for (const m of text.matchAll(CHAIN)) {
    // Mérve élesben (2026-09-24, felvételi-feladatlap lecke): „(500 + 480) : 2 = 490” — a minta a zárójel
    // UTÁNI „2 = 490”-nél is elindult (szóköz választotta el), és hamis állításnak vette. Ha a lánc előtt
    // (szóközt átugorva) művelet vagy zárójel áll, a kifejezés közepéről indult: nem ítéljük meg.
    const prefix = text.slice(0, m.index!).trimEnd();
    const lead = prefix.slice(-1);
    // Egy műveleti jel csak akkor jelent kifejezés-közepet, ha előtte szám vagy zárójel áll — a „Nem:”
    // címke kettőspontja nem osztás (a section-patch teszt „Nem: 12 · 2 = 48 téves” esete).
    const beforeLead = prefix.slice(0, -1).trimEnd().slice(-1);
    if (/^[()[\]]$/.test(lead) ||(new RegExp(`[${OPS}=]`).test(lead) && /[\d)\]]/.test(beforeLead))) continue;
    // Gyök/hatvány/abszolútérték jel a lánc előtt („√25 = 5”, „|−3| = 3”): a jel nem része a kiértékelt kifejezésnek — nem ítéljük meg.
    if (/[√∛∜|^]$/u.test(prefix)) continue;
    // ARITM-MODULO-HAMIS: „7 % 3 = 1” is checked as a remainder (a real error like „7 % 3 = 2” still fires); other `%` leads are skipped.
    let modulo: { a: number; b: number } | null = null;
    if (lead === "%") {
      const a = moduloLeftOperand(prefix, text.slice(prefix.length, m.index!));
      const b = MODULO_RIGHT.test(m[1].trim()) ? moduloInteger(m[1].trim()) : null;
      if (a === null || b === null || b <= 0) continue;
      modulo = { a, b };
    }
    // P-029 S4a (mérve: „CO2 = 44”, „CH4 = 16”, „ΔH1 = −120 kJ/mol”, „Q1 = −200 kJ”): a betűhöz KÖZVETLENÜL tapadó számjegy vegyjel- vagy
    // jelindex, nem önálló szám — a lánc a jel közepéről indult, az állítás nem számolás.
    if (/[\p{L}_]$/u.test(text.slice(0, m.index!))) continue;
    // Spec 2026-10-05-s3-katalogus-bank (mérve a szülő-ellenőrzött korpuszon): ismeretlenes egyenlet — „x + 5 = 12”,
    // „3x + 2 = 11”, „__ × 5 = 15” — a lánc az ismeretlen UTÁN indult („5 = 12”), és helyes egyenletet hamisnak vett (a bank-
    // csomag ellenőrzésében is). Ha a műveleti jel előtt egybetűs ismeretlen (nem szó része, nem szóközös mértékegység),
    // együttható+betű („3x”) vagy kitöltendő hely (_ ? □ …) áll, a kifejezés közepéről indult: nem ítéljük meg.
    if (new RegExp(`[${OPS}=]`).test(lead)) {
      const beforeOp = prefix.slice(0, -1).trimEnd();
      const unknownLead = /(?:^|[^\p{L}\d\s])\s*\p{L}$/u.test(beforeOp) || /(?:^|\s)\p{L}$/u.test(beforeOp) && !/\d\s+\p{L}$/u.test(beforeOp);
      const coefficientLead = /\d\p{L}$/u.test(beforeOp);
      const placeholderLead = /(?:_+|\?|[□☐▢⬜◻]|…|\.{3})$/u.test(beforeOp);
      if (unknownLead || coefficientLead || placeholderLead) continue;
    }
    const segments = `${m[1]}${m[2]}`.split("=").map((seg) => seg.trim());
    // 3. élő futás (run e79ab9da): „980 Ft : 2 = 490 Ft” — a mértékegység töri meg a kifejezést, a
    // minta a „2 = 490”-től indult. Szám + mértékegység + műveleti jel előtt: ha az a szám maga nem
    // egy hosszabb kifejezés része, mértékegység nélkül értékeljük („980 : 2 = 490”); különben kihagyjuk.
    const unitLead = prefix.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*[\\p{L}%°²³/]{1,8}\\.?\\s*([${OPS}])$`, "u"));
    // Élő futás 68a5b500: „15 nap: 60 : 15 = 4” — a szóhoz tapadó kettőspont címke, nem osztás.
    if (unitLead && !(unitLead[2] === ":" && !/\s:$/.test(prefix))) {
      const head = prefix.slice(0, prefix.length - unitLead[0].length).trimEnd();
      const headLast = head.slice(-1);
      const headMid = /[()]/.test(headLast) || (new RegExp(`[${OPS}=]`).test(headLast)
        && new RegExp(`(?:[\\d)]|\\d\\s*[\\p{L}%°²³/]{1,8}\\.?)$`, "u").test(head.slice(0, -1).trimEnd()));
      if (headMid) continue;
      segments[0] = `${unitLead[1]} ${unitLead[2]} ${segments[0]}`;
    }
    // „1/15 = 4 km” (a teljes út 1/15-e 4 km): hányad = mennyiség jelölés, nem számolási állítás.
    const after = text.slice(m.index! + m[0].length);
    // Spec 2026-10-05-s3-katalogus-bank (mérve: „= 6,3T”, „= 168(2,8 − m)”, „= 48π”, „= 3(x + 8)”): ha a lánc utolsó száma
    // KÖZVETLENÜL betűhöz/ismeretlenhez/zárójelhez tapad, az implicit szorzás vagy ismeretlen — nem tisztán számértékű állítás.
    if (/^[\p{L}(]/u.test(after)) continue;
    // A lánc után műveleti jel folytatja a kifejezést, de nem kiértékelhetően („16/24 = 2/?”, „= 3 · _”): nem állítás.
    // A betűhöz tapadó kötőjel magyar toldalék („= 48-at”), nem kivonás — az ilyen állítást megítéljük.
    if (new RegExp(`^\\s*[${OPS}]`).test(after) && !/^-\p{L}/u.test(after)) continue;
    // Helyiérték-bontás („30 = 3 tízes”, „43 = 4 tízes + 3 egyes”): a jobb oldal nem szám, hanem darab-helyiérték.
    if (/^\s*(?:tízes|egyes|százas|ezres|tízezres|tized|század|ezred)(?!\p{L})/u.test(after)) continue;
    // Időpont („11:45 → 12:45 = 1 óra”): a szóköz nélküli ó:pp nem osztás.
    if (/^\d{1,2}:\d{2}$/.test(m[1].trim()) && /^\s*(?:óra|perc|h\b|min)/u.test(after)) continue;
    // Szóközzel elválasztott szám után indult lánc („2 2 = 1 félidő” — egymás alá írt tört kinyert maradéka): töredék, nem állítás.
    if (/\d\s+$/.test(text.slice(0, m.index!))) continue;
    if (segments.length === 2 && /^\d+\s*\/\s*\d+$/.test(segments[0]) && /^\d+(?:[.,]\d+)?$/.test(segments[1]) && /^\s*[a-záéíóöőúüű%]/i.test(after)) continue;
    // Spec 2026-10-05-s3-katalogus-bank (mérve a szülő-ellenőrzött korpuszon): maradékos osztás — „13 ÷ 4 = 3 maradék 1” helyes;
    // tört eredményként („3.25”) hamisnak látszott. Itt a = b·q + r, 0 ≤ r < b a szabály.
    // Írásmódok (mérve): „= 3 maradék 1”, „= 3 (maradék 9)”, „= 21 (m: 1)”, „= 3, és 2 marad”.
    const remainder = after.match(/^\s*[,(]?\s*(?:maradék|marad|m\.?)\s*:?\s*(\d+)/iu) ?? after.match(/^\s*,?\s*és\s+(\d+)\s+(?:a\s+)?marad/iu);
    if (remainder && segments.length === 2) {
      const div = segments[0].match(/^(\d+)\s*[:÷/]\s*(\d+)$/u);
      if (div && /^\d+$/.test(segments[1])) {
        const a = Number(div[1]), b = Number(div[2]), q = Number(segments[1]), r = Number(remainder[1]);
        if (!(b > 0 && r < b && a === b * q + r)) problems.push(`${segments[0].replace(/\s+/g, " ")} = ${q} maradék ${r} (helyesen: ${b > 0 ? `${Math.floor(a / b)} maradék ${a % b}` : "nem értelmezett"})`);
        continue;
      }
    }
    // Tört-bővítés/-egyszerűsítés jelölése („8÷4 / 12÷4 = 2/3”: számláló és nevező külön osztva) — nem balról jobbra értékelendő.
    const fractionOp = (seg: string) => /\s\/\s/.test(seg) && /[÷:]/.test(seg);
    const values = segments.map((seg) => fractionOp(seg) ? null : evaluateTerm(seg));
    if (modulo) { segments[0] = `${modulo.a} % ${modulo.b}`; values[0] = modulo.a % modulo.b; }
    // Spec 2026-10-21-c8-szamolas-kapu (A; mérve: „0: 4 + 0 = 4”, „1: 5 + 6 + 1 = 12”, „40 · 6: 4 · 6 = 24”): a számhoz TAPADÓ, utána
    // szóközös kettőspont lépés-címke is lehet — ha a címke utáni olvasat igaz, az első tag a címke utáni érték (a „12: 4 = 3” osztás-
    // olvasata is igaz). Review #364 (Codex P1): csak az ELSŐ tag olvasata cserélődik — a lánc többi tagja („0: 4 + 0 = 4 = 5”) ellenőrzött.
    const labelled = segments.length >= 2 ? segments[0].match(/^.*\d:\s+(.+)$/su) : null;
    if (labelled && values[1] != null && (values[0] === null || Math.abs(values[0] - values[1]) > 1e-6)) {
      const alt = evaluateTerm(labelled[1]);
      if (alt !== null && Math.abs(alt - values[1]) < 1e-6) values[0] = alt;
    }
    // Sorszám + ezres tagolás kétértelműsége („3 133 + 126 = 259” = a 3. lépés): ha a vezető csoport elhagyásával az állítás igaz,
    // nem ítéljük hamisnak (a valódi ezres tagolású hamis állítás így sem marad rejtve, ha a rövidebb olvasat is hamis). Review #364:
    // ugyanígy csak az első tag olvasata cserélődik, a lánc többi tagja ellenőrzött.
    const leadGroup = segments[0].match(/^\d{1,3}\s+(?=\d{3}(?!\d))/);
    if (leadGroup && values[0] !== null && values[1] != null && Math.abs(values[0] - values[1]) > 1e-6) {
      const alt = evaluateTerm(segments[0].slice(leadGroup[0].length));
      if (alt !== null && Math.abs(alt - values[1]) < 1e-6) values[0] = alt;
    }
    // „1/2 = 0,5 = 50%”: a százalékjellel záruló utolsó tag a század része.
    const percent = /^\s*%/.test(after);
    const rawPercent = percent ? values.at(-1) ?? null : null;
    if (percent && rawPercent != null) values[values.length - 1] = rawPercent / 100;
    const decimals = segments.map(writtenDecimals);
    for (let i = 1; i < segments.length; i++) {
      const a = values[i - 1], b = values[i];
      if (a === null || b === null) continue;
      const lastPercent = i === segments.length - 1 && rawPercent != null;
      // Rounded result (owner decision 2026-12-06). Two written numbers differ by at least one unit of the finer one unless the left
      // is the longer decimal („2,158 = 2,16”, a refinement), so same-precision pairs („2,16 = 2,17”) stay exact without a guard.
      // P-029-S4A-SZAZALEK-HAMIS (mért, Render 2026-12-04: „10 / 200 · 100 = 5%-os”): a százalékszámítás írásmódjában
      // („rész / egész · 100 = N%”) N maga a bal oldal értéke — a nyers olvasat csak kifejezett 100-szoros szorzásnál érvényes
      // (a lánc egy korábbi tagjában is: „15 / 695 · 100 = 2,158 = 2,16%”).
      if (lastPercent && segments.slice(0, i).some(times100)
        && (Math.abs(a - rawPercent) <= 1e-6 || matchesAtWrittenDecimals(a, rawPercent, decimals[i]))) continue;
      // The hundredths reading of „N%” is written with two more decimals than N; an integer result stays strict.
      if (matchesAtWrittenDecimals(a, b, decimals[i] ? decimals[i]! + (lastPercent ? 2 : 0) : null)) continue;
      if (Math.abs(a - b) > 1e-6) { problems.push(`${segments[i - 1].replace(/\s+/g, " ")} = ${segments[i].replace(/\s+/g, " ")} (helyesen: ${a})`); break; }
    }
  }
  // P-029-TABLA-ARITMETIKA: a „3/4 bővítve 3-mal: 9/16” szerkezet és a törttáblázat-sor nem `=`-es — külön ellenőrző.
  problems.push(...fractionOperationClaims(text));
  return problems;
}

const LONE_SIGNED_NUMBER = /^([+\-−–]?)\s*(\d+(?:[.,]\d+)?)$/;

/**
 * Spec 2026-10-04-bank-tartalek-es-elojel (mért: a required `["-13","13"]` a +13-at is elfogadta a -13 helyett): egy VAGY-
 * csoportban (required/bonus) a nem nulla szám és az ellentettje együtt előjel-kétértelmű — a pontozó bármelyiket elfogadná.
 * Külön csoportban (ÉS) mindkettő jogos lehet (pl. „mindkét szám abszolút értéke 13”), azt nem jelezzük.
 */
export function signAmbiguousRubricProblems(task: { id: string; required?: unknown; bonus?: unknown }): string[] {
  const problems: string[] = [];
  for (const groups of [task.required, task.bonus]) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      if (!Array.isArray(group)) continue;
      const signs = new Map<number, Set<string>>();
      for (const alt of group) {
        const m = typeof alt === "string" ? alt.trim().match(LONE_SIGNED_NUMBER) : null;
        const value = m ? Number(m[2].replace(",", ".")) : 0;
        if (!m || value === 0) continue;
        if (!signs.has(value)) signs.set(value, new Set());
        signs.get(value)!.add(m[1] && m[1] !== "+" ? "-" : "+");
      }
      for (const [value, set] of signs) if (set.size === 2) problems.push(`${task.id}: előjel-kétértelmű rubrika: egy csoport a ${value}-t és a -${value}-t is elfogadja (${JSON.stringify(group)}) — csak a helyes előjelű érték maradjon.`);
    }
  }
  return problems;
}

/** Bank items' texts with false arithmetic, for the packet validator. */
export function arithmeticClaimProblems(packet: { methods?: Array<{ id: string; prompt?: string; answer?: string }>; tasks?: Array<{ id: string; q?: string; sample?: string; typedAnswers?: readonly TypedAnswer[]; required?: unknown; bonus?: unknown }>; quiz?: Array<{ id: string; question?: string; feedbackPerOption?: string[] }> }): string[] {
  const problems: string[] = [];
  for (const t of packet.tasks ?? []) problems.push(...signAmbiguousRubricProblems(t));
  for (const m of packet.methods ?? []) for (const bad of falseArithmeticClaims(`${m.prompt ?? ""}\n${m.answer ?? ""}`)) problems.push(`${m.id}: hibás számítás a módszerben: ${bad}`);
  for (const t of packet.tasks ?? []) for (const bad of falseArithmeticClaims(`${t.q ?? ""}\n${t.sample ?? ""}`)) problems.push(`${t.id}: hibás számítás a feladatban vagy a mintában: ${bad}`);
  // Spec 2026-09-30 (U1, C13): a típusos REFERENCIA igazsága — a kérdés kifejezéséből újraszámolva (a típusos mező önmagában
  // nem javítja a hibás számítást: Astra 4–6. kör, korpusz 5e9e2a84 „111”).
  // A tétel-azonosító a sor elején (javítási jogosultság és mentés is így ismeri fel a tételhibát).
  for (const t of packet.tasks ?? []) if (t.typedAnswers?.length && t.q) problems.push(...referenceValueProblems({ id: t.id, q: t.q, typedAnswers: t.typedAnswers }).map((p) => p.startsWith(`${t.id}: `) ? `${t.id}: hibás referencia: ${p.slice(t.id.length + 2)}` : `${t.id}: hibás referencia: ${p}`));
  for (const q of packet.quiz ?? []) for (const bad of falseArithmeticClaims(`${q.question ?? ""}\n${(q.feedbackPerOption ?? []).join("\n")}`)) problems.push(`${q.id}: hibás számítás a kérdésben vagy a magyarázatban: ${bad}`);
  return problems;
}
