import { langSegments, type ClipForeignLangCode } from "./clip-lang";

/**
 * KISFILM-NYELVI-NATIV-HANG — language gate ("nyelvkapu", owner rule 2026-12-05: "az angol hang ne olvasson magyar szöveget, mert
 * az úgy akcentusos, és magyar hang ne olvasson angolt"; the same for German / French). Deterministic, no network: it runs on the
 * MARKED narration ([en]…[/en]) BEFORE any synthesis.
 *  (a) a marked foreign segment must not contain Hungarian-only letters (per language: German keeps ä ö ü ß, French its own
 *      accents) or common Hungarian function words (word boundary, small list);
 *  (b) the unmarked (Hungarian) text must not contain common function words of the lesson's language, letters only that language
 *      has, or a phrase of the clip that is marked elsewhere (the clip's own term list) without its mark.
 * Proper names and numbers do not trigger it: digits are no letters, a capitalised word inside a multi-word foreign segment is a
 * name (e.g. "My name is Péter."), and the word lists leave out words that are also Hungarian ("is", "a", "le", "ma", "mit"…).
 */
export const LANG_GATE = "nyelvkapu";

const LANG_NAME_HU: Record<ClipForeignLangCode, string> = { en: "angol", de: "német", fr: "francia" };

/** Hungarian letters the native voice of the language never reads natively (German ö / ü and French é are their own). */
const HU_LETTERS_IN_FOREIGN: Record<ClipForeignLangCode, RegExp> = {
  en: /[áéíóöőúüű]/iu,
  de: /[áéíóőúű]/iu,
  fr: /[áíóöőúű]/iu,
};

/** Letters only the foreign language has: in the Hungarian text they mean an unmarked foreign word. */
const FOREIGN_ONLY_LETTERS: Record<ClipForeignLangCode, RegExp | null> = {
  en: null,
  de: /[äß]/iu,
  fr: /[àâçèêëîïôùûœæÿ]/iu,
};

/** Loanwords a native voice of the language reads natively despite a Hungarian-looking letter (whole word, case-insensitive). */
const FOREIGN_LOANWORDS: Record<ClipForeignLangCode, ReadonlySet<string>> = {
  en: new Set(["café", "cafés", "cliché", "fiancé", "fiancée", "résumé", "naïve", "déjà", "über"]),
  de: new Set(["café", "cafés", "varieté", "résumé", "attaché", "exposé", "kommuniqué", "coupé", "dragée"]),
  fr: new Set([]),
};

/** Common Hungarian function words — never inside a foreign segment. */
const HU_FUNCTION_WORDS = ["a", "az", "és", "hogy", "nem", "is", "egy", "ez", "mint", "vagy", "nincs", "azt", "ezt", "meg", "pedig", "de",
  "szó", "szót", "jelenti", "jelentése", "mondat", "igen", "én", "te", "ő", "mi", "ti", "ők", "vagyok", "így", "itt", "ott", "amikor", "mert",
  "csak", "már", "még", "kell", "lesz", "olyan", "vagyis", "tehát", "angolul", "németül", "franciául", "magyarul"];
/** Hungarian words that are also words of the language (English "a", "is"; French "a", "de", "te", "mi") — not an error there. */
const HU_ALSO_FOREIGN: Record<ClipForeignLangCode, ReadonlySet<string>> = {
  en: new Set(["a", "is", "mint"]),
  de: new Set([]),
  fr: new Set(["a", "de", "te", "mi"]),
};

/**
 * Common function words of the language — never unmarked in the Hungarian text. Left out on purpose: words that are also Hungarian
 * (en "is" / "a" / "has" / "be" / "no" / "he", de "mit" / "ja" / "du" / "hat" / "Tag", fr "le" / "ma" / "du" / "a").
 */
const FOREIGN_FUNCTION_WORDS: Record<ClipForeignLangCode, ReadonlySet<string>> = {
  en: new Set(["the", "are", "you", "your", "my", "what", "how", "do", "does", "don't", "doesn't", "this", "that", "please", "thank", "thanks",
    "hello", "it", "it's", "i'm", "what's", "where", "who", "why", "have", "can", "yes", "we", "they", "she", "his", "her", "our", "and", "of",
    "with", "from", "goodbye", "sorry", "am", "isn't", "aren't"]),
  de: new Set(["der", "die", "das", "ich", "und", "ist", "nicht", "ein", "eine", "einen", "sie", "wir", "ihr", "bin", "bist", "sind",
    "hallo", "bitte", "danke", "guten", "morgen", "auf", "wiedersehen", "heiße", "heißt", "mein", "meine", "dein", "wie", "geht's", "gut",
    "nein", "haben", "habe", "es", "zu", "den", "dem"]),
  fr: new Set(["la", "les", "je", "est", "tu", "il", "elle", "nous", "vous", "un", "une", "des", "et", "oui", "non", "merci", "bonjour",
    "bonsoir", "salut", "au", "revoir", "avec", "pour", "dans", "c'est", "s'il", "j'ai", "suis", "sont", "mon", "ton", "ta", "très",
    "comment", "qui", "que", "ce", "ces", "en", "on", "plaît"]),
};

/** A clip term is distinctive (not also a Hungarian word) when it has several words or a spelling Hungarian does not use. */
const DISTINCT_SPELLING: Record<ClipForeignLangCode, RegExp> = {
  en: /th|w|q|x|ph|ck|ee|oo|ea|ou|ay|ey|oy|(?:^|[^glnt])y/iu,
  de: /sch|ch|ei|ie|eu|äu|ß|ä|w|qu|tz|pf/iu,
  fr: /eau|ou|oi|qu|ç|è|ê|à|â|ô|û|î|ï|œ|gn/iu,
};

const WORD = /[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*/gu;
const normalize = (text: string) => text.replace(/[’‘ʼ]/gu, "'");
const isGateLang = (code: string): code is ClipForeignLangCode => code in LANG_NAME_HU;

type Token = { word: string; lower: string; index: number; sentenceStart: boolean };
function tokens(text: string): Token[] {
  return [...text.matchAll(WORD)].map((m) => {
    const before = text.slice(0, m.index).trimEnd();
    return { word: m[0], lower: m[0].toLowerCase(), index: m.index, sentenceStart: !before || /[.!?…:;]$/u.test(before) };
  });
}
const capitalised = (word: string) => /^\p{Lu}/u.test(word);

function foreignSegmentProblems(text: string, code: ClipForeignLangCode): string[] {
  const out: string[] = [];
  const words = tokens(text);
  const huAlso = HU_ALSO_FOREIGN[code];
  for (const t of words) {
    // A capitalised word in a multi-word segment is a name ("My name is Péter.") — the native voice reads names as part of the sentence.
    const name = capitalised(t.word) && words.length >= 2;
    const letter = HU_LETTERS_IN_FOREIGN[code].exec(t.word)?.[0];
    if (letter && !name && !FOREIGN_LOANWORDS[code].has(t.lower)) out.push(`a [${code}] részben magyar betű (${letter}): „${t.word}” — ${LANG_NAME_HU[code]} hang magyar szöveget nem olvashat`);
    else if (HU_FUNCTION_WORDS.includes(t.lower) && !huAlso.has(t.lower) && !(capitalised(t.word) && !t.sentenceStart)) out.push(`a [${code}] részben magyar szó: „${t.word}” — ${LANG_NAME_HU[code]} hang magyar szöveget nem olvashat`);
  }
  return out;
}

function hungarianSegmentProblems(text: string, code: ClipForeignLangCode, terms: readonly string[]): string[] {
  const out: string[] = [];
  const name = LANG_NAME_HU[code];
  const tag = `[${code}]…[/${code}]`;
  for (const t of tokens(text)) {
    // English "I": the pronoun, not the Roman numeral ("I. osztály") or the letter's name ("az I betű").
    const pronounI = code === "en" && t.word === "I" && !/^\s*(?:\.|betű)/u.test(text.slice(t.index + 1));
    if (pronounI || (t.word !== "I" && FOREIGN_FUNCTION_WORDS[code].has(t.lower))) out.push(`jelöletlen ${name} szó a magyar szövegben: „${t.word}” — magyar hang ${name} szöveget nem olvashat, jelöld így: ${tag}`);
    else {
      const letter = FOREIGN_ONLY_LETTERS[code]?.exec(t.word)?.[0];
      if (letter) out.push(`jelöletlen ${name} betű (${letter}) a magyar szövegben: „${t.word}” — jelöld így: ${tag}`);
    }
  }
  for (const term of terms) {
    const pattern = term.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
    if (new RegExp(`(?<![\\p{L}\\p{N}'])${pattern}(?![\\p{L}\\p{N}'])`, "iu").test(text)) out.push(`jelöletlen ${name} kifejezés a magyar szövegben: „${term}” (máshol jelölve) — jelöld így: ${tag}`);
  }
  return out;
}

/**
 * The clip's own term list: the marked foreign phrases of all its narration units that have a word with a spelling Hungarian does
 * not use or a function word of the language (a single "film" / "taxi" / "most" or "December 24" could be Hungarian: no term).
 */
export function clipLangTerms(markedTexts: readonly string[], code: string): string[] {
  if (!isGateLang(code)) return [];
  const terms = new Set<string>();
  for (const text of markedTexts) {
    for (const seg of langSegments(normalize(text))) {
      if (seg.lang !== code) continue;
      const phrase = seg.text.replace(/^[\s"„«(]+|[\s.,!?…;:"”»)]+$/gu, "").replace(/\s+/gu, " ");
      // A wrongly marked (Hungarian) segment is no term; "December 24" is Hungarian too ("december 24") — a term needs a word
      // with a non-Hungarian spelling or a function word of the language.
      if (!/\p{L}/u.test(phrase) || foreignSegmentProblems(phrase, code).length) continue;
      if (phrase.split(" ").some((w) => DISTINCT_SPELLING[code].test(w) || FOREIGN_FUNCTION_WORDS[code].has(w.toLowerCase()))) terms.add(phrase);
    }
  }
  return [...terms];
}

/**
 * The gate on ONE marked narration text: the problems (Hungarian, for the repair prompt and the log), empty when it may be
 * synthesised. `terms`: the clip's marked phrases (`clipLangTerms`) — an unmarked occurrence of one is an error too.
 */
export function langGateProblems(marked: string, code: string, opts: { terms?: readonly string[] } = {}): string[] {
  if (!isGateLang(code)) return [];
  const problems: string[] = [];
  for (const seg of langSegments(normalize(marked))) {
    if (seg.lang === code) problems.push(...foreignSegmentProblems(seg.text, code));
    else if (seg.lang) problems.push(`a(z) [${seg.lang}] jelölés nem ennek a leckének a nyelve (${code})`);
    else problems.push(...hungarianSegmentProblems(seg.text, code, opts.terms ?? []));
  }
  return [...new Set(problems)];
}

/** The gate on every narration unit of a clip (steps / scenes) with the clip's own term list: problems per unit, in order. */
export function unitsLangGate(markedTexts: readonly string[], code: string): string[][] {
  const terms = clipLangTerms(markedTexts, code);
  return markedTexts.map((text) => langGateProblems(text, code, { terms }));
}
