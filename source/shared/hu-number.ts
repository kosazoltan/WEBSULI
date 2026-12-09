/**
 * Hungarian grammar for numerals written with digits (docs/specs/2026-12-06-mobil-szam-nevelo.md).
 * The definite article and the elative suffix follow the SPOKEN form of the number:
 * "az 58-ból" (ötvennyolc), "a 98-ból" (kilencvennyolc), "a 104-ből" (száznégy), "az 1500-ból" (ezerötszáz).
 */

const UNIT_ELATIVE = ["ból", "ből", "ből", "ból", "ből", "ből", "ból", "ből", "ból", "ből"] as const; // nulla, egy … kilenc
const TEN_ELATIVE = ["ből", "ből", "ból", "ból", "ből", "ből", "ból", "ből", "ból", "ből"] as const; // (index 0 unused), tíz, húsz … kilencven
const GROUP_ELATIVE = ["ból", "ből", "ból", "ból"] as const; // (unused), ezer, millió, milliárd

function normalize(n: number): number {
  return Number.isFinite(n) ? Math.floor(Math.abs(n)) : 0;
}

/** Definite article before a non-negative integer written with digits: "az" when its spoken form starts with a vowel. */
export function huArticle(value: number): "a" | "az" {
  let n = normalize(value);
  let magnitude = 0;
  while (n >= 1000) { n = Math.floor(n / 1000); magnitude++; }
  // ezer, egymillió, egymilliárd
  if (magnitude > 0 && n === 1) return "az";
  const hundreds = Math.floor(n / 100), tens = Math.floor((n % 100) / 10), units = n % 10;
  if (hundreds > 0) return hundreds === 5 ? "az" : "a"; // ötszáz vs. száz, kétszáz …
  if (tens > 0) return tens === 5 ? "az" : "a"; // ötven vs. tíz, húsz …
  return units === 1 || units === 5 ? "az" : "a"; // egy, öt
}

/** Elative suffix (-ból / -ből) for a non-negative integer written with digits, by the vowel harmony of its last spoken word. */
export function huElative(value: number): "ból" | "ből" {
  let n = normalize(value);
  if (n === 0) return UNIT_ELATIVE[0];
  let magnitude = 0;
  while (n % 1000 === 0) { n = n / 1000; magnitude++; }
  // The last spoken word is the group name: ezer, millió, milliárd (and larger: -ból).
  if (magnitude > 0) return GROUP_ELATIVE[Math.min(magnitude, GROUP_ELATIVE.length - 1)];
  const units = n % 10, tens = Math.floor((n % 100) / 10);
  if (units > 0) return UNIT_ELATIVE[units];
  if (tens > 0) return TEN_ELATIVE[tens];
  return "ból"; // száz, kétszáz …
}

/** "a/az N-ból/-ből" — e.g. "15 feladat az 58-ból", "25 kérdés a 98-ból". */
export function huOutOf(value: number): string {
  return `${huArticle(value)} ${normalize(value)}-${huElative(value)}`;
}
