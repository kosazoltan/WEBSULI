/**
 * MOBIL-KOZMETIKAI-KOR (docs/specs/2026-12-07-mobil-kozmetikai-kor.md, C1b): how a typed answer's internal part label appears in a
 * learner message. A single-part task names no part ("A feladat …") — the stored label (usually "a") would read as an article; a
 * multi-part task gets the correct definite article and a marked label: "Az a) rész", "A b) rész", "A 2. rész", "A „hányados” rész".
 */
import { huArticle } from "./hu-number";

/** Letters whose Hungarian NAME starts with a vowel sound (ef, el, em, en, er, es, iksz, ipszilon) take "az". */
const VOWEL_NAMED_LETTERS = new Set(["f", "l", "m", "n", "r", "s", "x", "y"]);
const VOWEL = /^[aáeéiíoóöőuúüű]/iu;

function capitalize(article: "a" | "az"): string {
  return article === "az" ? "Az" : "A";
}

/** The marked label and its article (lower-case), or `null` for a single-part task. */
function partNoun(part: string, partCount: number): { article: "a" | "az"; label: string } | null {
  if (partCount <= 1) return null;
  const trimmed = part.trim().replace(/[).]+$/u, "");
  if (/^\d+$/u.test(trimmed)) return { article: huArticle(Number(trimmed)), label: `${trimmed}.` };
  if (/^\p{L}$/u.test(trimmed)) {
    const lower = trimmed.toLocaleLowerCase("hu");
    return { article: VOWEL.test(lower) || VOWEL_NAMED_LETTERS.has(lower) ? "az" : "a", label: `${trimmed})` };
  }
  const word = trimmed.replace(/^az?\s+/iu, "");
  return { article: VOWEL.test(word) ? "az" : "a", label: `„${word}”` };
}

/** Sentence-initial subject: "A feladat" / "Az a) rész" / "A „hányados” rész". */
export function huPartSubject(part: string, partCount: number): string {
  const noun = partNoun(part, partCount);
  return noun ? `${capitalize(noun.article)} ${noun.label} rész` : "A feladat";
}

/** Sentence-initial allative ("-hoz/-hez"): "A feladathoz" / "Az a) részhez". */
export function huPartAllative(part: string, partCount: number): string {
  const noun = partNoun(part, partCount);
  return noun ? `${capitalize(noun.article)} ${noun.label} részhez` : "A feladathoz";
}
