import { hasLangMarks, langSegments } from "./clip-lang";
/**
 * Számok magyar kiolvasása a kisfilm hangjához (spec 2026-11-10-fejezet-kisfilmek-v2, 9e). A hangmodell a számjegyet bizonytalanul
 * olvassa, a forgatókönyvíró pedig elgépelheti a kiírt számot (mért eset: „Százthúsz”) — ezért a felolvasandó szövegben a számjegyeket
 * a program írja át szavakká. Tiszta függvények.
 */
const ONES = ["", "egy", "kettő", "három", "négy", "öt", "hat", "hét", "nyolc", "kilenc"];
const TENS = ["", "tíz", "húsz", "harminc", "negyven", "ötven", "hatvan", "hetven", "nyolcvan", "kilencven"];

function below1000(n: number): string {
  let out = "";
  const hundreds = Math.floor(n / 100), rest = n % 100, tens = Math.floor(rest / 10), ones = rest % 10;
  if (hundreds) out += (hundreds === 1 ? "" : hundreds === 2 ? "két" : ONES[hundreds]) + "száz";
  if (tens === 1 && ones) out += "tizen" + ONES[ones];
  else if (tens === 2 && ones) out += "huszon" + ONES[ones];
  else out += TENS[tens] + ONES[ones];
  return out;
}

/** Egész szám (0 – 999 999) magyarul; a tartományon kívül a számjegyek maradnak. */
export function huNumberWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  if (n === 0) return "nulla";
  const thousands = Math.floor(n / 1000), rest = n % 1000;
  const head = thousands ? (thousands === 1 ? "" : below1000(thousands).replace(/kettő$/, "két")) + "ezer" : "";
  // 2000 fölött az ezresek és a maradék közé kötőjel kerül (kétezer-ötszáz); a kiejtést ez nem érinti.
  return head + (thousands && rest && n > 2000 ? "-" : "") + (rest ? below1000(rest) : "");
}

/** A nevező neve: „negyed”, „tizenketted”, „huszonnegyed”, „harmincötöd” (2–1000). */
const DENOM_ONES = ["", "egyed", "ketted", "harmad", "negyed", "ötöd", "hatod", "heted", "nyolcad", "kilenced"];
const DENOM_TENS = ["", "tized", "huszad", "harmincad", "negyvened", "ötvened", "hatvanad", "hetvened", "nyolcvanad", "kilencvened"];
function denominatorHu(n: number): string {
  if (n === 1000) return "ezred";
  const rest = n % 100, ones = rest % 10;
  if (!rest) return below1000(n) + "ad";
  if (ones) return below1000(n - ones).replace(/tíz$/, "tizen").replace(/húsz$/, "huszon") + DENOM_ONES[ones];
  return below1000(n - rest) + DENOM_TENS[rest / 10];
}
/**
 * „3/4” → „három negyed”, „3/4-nek” → „három negyednek”. A perjeles alakot („három/négy”) a hangmodell bizonytalanul olvassa (mérve 2026-12-29:
 * „három per négy”, „három pár négy”). Csak valódi tört: a számláló legfeljebb háromjegyű, így a „2026/27” tanév változatlan.
 */
function fractionsHu(text: string): string {
  return text.replace(/(?<![\d/.,])(\d{1,3})\/(\d{1,4})(?:-(\p{L}+))?(?![\d/]|[.,]\d)/gu, (match, a: string, b: string, suffix: string | undefined) => {
    const d = Number(b);
    if (d < 2 || d > 1000 || /^0./.test(a) || b.startsWith("0")) return match;
    return `${huNumberWords(Number(a)).replace(/kettő$/, "két")} ${joinSuffix(denominatorHu(d), suffix)}`;
  });
}

const FRACTION = ["", "tized", "század", "ezred"];
/** A szöveg számjegyei szavakkal: egészek és (legfeljebb három tizedesjegyű) tizedes törtek; a többi változatlan. */
function numbersHu(text: string): string {
  return text.replace(/(\d{1,6})(?:[.,](\d{1,3}))?(?!\d)/g, (match, whole: string, fraction?: string) => {
    if (whole.length > 1 && whole.startsWith("0")) return match;
    const base = huNumberWords(Number(whole));
    // KISFILM-HANG-TERMESZETES: "2,25" is "két egész huszonöt század" (the attributive form before "egész").
    return fraction ? `${base.replace(/kettő$/, "két")} egész ${huNumberWords(Number(fraction))} ${FRACTION[fraction.length]}` : base;
  });
}

/*
 * KISFILM-HANG-TERMESZETES (docs/specs/2026-12-02-kisfilm-hang-elevenlabs.md): Hungarian spoken forms before the voice, for every
 * provider — only KNOWN patterns (measured errors: "km/h" → "kilométer hálús", "HCl" → "H cél", "H2O" → "HkettőO"). The caption
 * keeps the written form; the hear gate and the narration estimate both run on this output.
 */
const ELEMENTS = new Set(("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru "
  + "Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th "
  + "Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og").split(" "));
/** Hungarian letter names (the school reading of a chemical symbol: HCl → há-cé-el). */
const LETTER: Record<string, string> = { a: "á", b: "bé", c: "cé", d: "dé", e: "é", f: "ef", g: "gé", h: "há", i: "i", j: "jé", k: "ká", l: "el", m: "em", n: "en", o: "o", p: "pé", q: "kú", r: "er", s: "es", t: "té", u: "u", v: "vé", w: "vé", x: "iksz", y: "ipszilon", z: "zé" };
/** Upper-case formulas made only of one-letter symbols are read only from this list ("IV", "OK", "USA" stay words). */
const UPPER_FORMULAS = new Set(["CO", "NO", "HF", "KOH"]);
/** Two-letter symbols that are Hungarian (or common) words: never alone… */
const WORD_SYMBOLS = new Set(["Al", "As", "In", "Am", "At", "Pa", "Re", "Ra", "Ar"]);
/** …or not at the start of a sentence ("Na, nézzük!", "Te is…", "Be kell…"). */
const INITIAL_WORD_SYMBOLS = new Set(["Na", "Ne", "Be", "Te", "Ti", "No", "Se", "Es", "He"]);
const SUB_DIGITS = "₀₁₂₃₄₅₆₇₈₉", SUP_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const plainDigits = (s: string) => s.replace(/[₀-₉]/g, (d) => String(SUB_DIGITS.indexOf(d))).replace(/[⁰¹²³⁴-⁹]/g, (d) => String(SUP_DIGITS.indexOf(d)));
/** A hyphenated case ending that is spoken joined ("HCl-t" → "há-cé-elt", "km/h-val" → "kilométer per órával"); others keep the hyphen. */
const CASE_SUFFIX = /^(?:t|[aeoö]t|b[ae]n?|b[óő]l|r[ae]|r[óő]l|[oeö]n|n|n[ae]k|n[áé]l|h[oeö]z|t[óő]l|ig|ért|ként|[uü]l|[ae]|j[ae]|i|[aeoö]s|s|[aeoö]?k|sz[oeö]r|kor|[bcdfghjklmnprstvz][ae]l|[bcdfghjklmnprstvz][áé])$/;
const joinSuffix = (word: string, suffix: string | undefined): string => {
  if (!suffix) return word;
  if (!CASE_SUFFIX.test(suffix)) return `${word}-${suffix}`;
  // Final a / e lengthens before a case ending (óra → órával).
  return word.replace(/a$/, "á").replace(/e$/, "é") + suffix;
};
const sentenceInitial = (before: string) => /(^|[.!?…:„"'(«])\s*$/.test(before);

function chemistryHu(text: string): string {
  return text.replace(/(?<![\p{L}\p{N}_])((?:[A-Z][a-z]?[0-9₀-₉]*)+)([⁰¹²³⁴-⁹]*[⁺⁻]|[+\-−](?=$|[\s.,;:!?)]))?(?:-(\p{L}+))?(?![\p{L}\p{N}])/gu, (match, core: string, charge: string | undefined, suffix: string | undefined, offset: number) => {
    const parts = [...core.matchAll(/([A-Z][a-z]?)([0-9₀-₉]*)/g)];
    if (!parts.every((p) => ELEMENTS.has(p[1]))) return match;
    const hasDigit = parts.some((p) => p[2]), twoLetter = parts.some((p) => p[1].length === 2);
    let formula: boolean;
    if (charge || hasDigit) formula = true;
    else if (parts.length === 1) formula = twoLetter && !WORD_SYMBOLS.has(core) && !(INITIAL_WORD_SYMBOLS.has(core) && sentenceInitial(text.slice(0, offset)));
    else formula = twoLetter || UPPER_FORMULAS.has(core);
    if (!formula) return match;
    const spoken = parts.flatMap((p) => [...[...p[1].toLowerCase()].map((c) => LETTER[c]), ...(p[2] ? [huNumberWords(Number(plainDigits(p[2])))] : [])]).join("-");
    let ion = "";
    if (charge) {
      const digits = plainDigits(charge.replace(/[⁺⁻+\-−]/g, ""));
      ion = ` ${digits ? `${huNumberWords(Number(digits))} ` : ""}${/[⁺+]/.test(charge) ? "plusz" : "mínusz"}`;
    }
    return joinSuffix(spoken + ion, suffix);
  });
}

/** Units read only right after a number (longest first). */
const UNITS: ReadonlyArray<readonly [string, string]> = [
  ["km/h", "kilométer per óra"], ["m/s²", "méter per szekundum négyzet"], ["m/s", "méter per szekundum"],
  ["km²", "négyzetkilométer"], ["dm²", "négyzetdeciméter"], ["cm²", "négyzetcentiméter"], ["mm²", "négyzetmilliméter"], ["m²", "négyzetméter"],
  ["dm³", "köbdeciméter"], ["cm³", "köbcentiméter"], ["m³", "köbméter"],
  ["kWh", "kilowattóra"], ["kPa", "kilopascal"], ["dkg", "dekagramm"],
  ["km", "kilométer"], ["dm", "deciméter"], ["cm", "centiméter"], ["mm", "milliméter"], ["kg", "kilogramm"], ["mg", "milligramm"],
  ["hl", "hektoliter"], ["dl", "deciliter"], ["cl", "centiliter"], ["ml", "milliliter"], ["kW", "kilowatt"], ["kJ", "kilojoule"], ["kN", "kilonewton"],
  ["Pa", "pascal"], ["Hz", "hertz"], ["°C", "Celsius-fok"],
  ["m", "méter"], ["g", "gramm"], ["l", "liter"], ["W", "watt"], ["J", "joule"], ["N", "newton"], ["°", "fok"], ["%", "százalék"],
];
const UNIT_WORD = new Map(UNITS);
const UNIT_RE = new RegExp(`(\\d(?:[.,]\\d+)?)([ \\u00a0\\u202f]?)(${UNITS.map(([u]) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|")})(?:-(\\p{L}+))?(?![\\p{L}\\p{N}²³])`, "gu");
function unitsHu(text: string): string {
  return text.replace(UNIT_RE, (_m, num: string, _space: string, unit: string, suffix: string | undefined) => `${num} ${joinSuffix(UNIT_WORD.get(unit)!, suffix)}`);
}

/** A minus sign before a number: "−5" / " -5" → "mínusz 5" (a hyphen between digits — "1912-ben", "3-5" — stays). */
const minusHu = (text: string) => text.replace(/−\s?(?=\d)/g, "mínusz ").replace(/(^|[\s(])-(?=\d)/g, "$1mínusz ");

/** The spoken form of a narration: chemical formulas, units after a number, minus sign, then the digits as words. */
export function spokenHu(text: string): string {
  // KISFILM-NYELVI-NATIV-HANG: a marked foreign segment ([en]…[/en]) is read by a native voice — never Hungarianised.
  if (hasLangMarks(text)) return langSegments(text).map((s) => (s.lang ? `[${s.lang}]${s.text}[/${s.lang}]` : spokenHuPlain(s.text))).join("");
  return spokenHuPlain(text);
}
function spokenHuPlain(text: string): string {
  return numbersHu(fractionsHu(minusHu(unitsHu(chemistryHu(text)))));
}
