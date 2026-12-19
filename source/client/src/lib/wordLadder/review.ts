import type { VocabEntry } from "../../data/vocabBank/types";
import { vocabEntryStep } from "../wordLadderGrading";

/**
 * Szólétra — melyik ismétlési tétel „a miénk” (végrehajtás J2a 4.; J0b 11. eltérés: az ismétlési sor KÖZÖS a hét
 * játékban, az idegen tételt a provider `null`-lal utasítja el, és a director a menetre átugorja).
 *
 * Saját tétel: a választott nyelv szóbankja (`vocab:<lang>:…`), a választott nyelv kézi / szerver-bankjának tétele
 * (`bank:word-ladder-hu-en:<id>`, ahol az id a MOSTANI nyelv szintlistájában van — minden nyelv ugyanazt a gameId-t
 * használja a kulcsban, ezért a puszta előtag nem elég: review #454), és a mostani tananyag-tétel (`mat:<id>`).
 * Évfolyam-bank és más játék tétele nem. Tiszta függvény.
 */
export function ownsReviewKey(
  key: string,
  ctx: { gameId: string; lang: string; bankIds: ReadonlySet<string>; materialKeys: ReadonlySet<string> },
): boolean {
  if (key.startsWith("vocab:")) return key.startsWith(`vocab:${ctx.lang}:`);
  if (key.startsWith("bank:")) {
    const prefix = `bank:${ctx.gameId}:`;
    return key.startsWith(prefix) && ctx.bankIds.has(key.slice(prefix.length));
  }
  if (key.startsWith("mat:")) return ctx.materialKeys.has(key);
  return false;
}

/**
 * Egy menet szó-őre (review #454, koordinátori pontosítás): ugyanaz a szó egy menetben csak egy irányban jelenhet meg.
 * - `remember(key, q)`: a megjelent kérdés (a director-kulcsával) — a menet végéig megmarad;
 * - `sameAsShown(key)`: menet közbeni ismétlésnél a MÁR LÁTOTT kérdés (ugyanaz az irány és szöveg), nem egy újragenerált,
 *   esetleg fordított irányú változat;
 * - `freshAllowed(key)`: új tétel csak akkor, ha a kulcsa (szóbankos tételnél a bejegyzés) még nem jelent meg.
 */
export function createRunWordGuard<Q>() {
  const shown = new Map<string, Q>();
  return {
    remember(key: string, q: Q): void {
      if (!shown.has(key)) shown.set(key, q);
    },
    sameAsShown(key: string): Q | null {
      return shown.get(key) ?? null;
    },
    freshAllowed(key: string): boolean {
      return !shown.has(key);
    },
    reset(): void {
      shown.clear();
    },
  };
}

/**
 * Review #768 (szintezés): the ladder step of every graded item, by its review key (first occurrence wins). `keyOf`
 * returns the director key of an item (`vocab:<lang>:<id>` / `bank:<gameId>:<id>`), or `null` to leave it out.
 */
export function ladderReviewStepMap<T>(buckets: readonly (readonly T[])[], keyOf: (item: T) => string | null): Map<string, number> {
  const out = new Map<string, number>();
  buckets.forEach((bucket, step) => {
    for (const item of bucket) {
      const key = keyOf(item);
      if (key !== null && !out.has(key)) out.set(key, step);
    }
  });
  return out;
}

/** Attach all loaded words, including entries not selected by this run. */
export function withVocabularySteps(manual: ReadonlyMap<string, number>, lang: string, entries: Iterable<VocabEntry>): Map<string, number> {
  const all = new Map(manual);
  for (const entry of entries) all.set(`vocab:${lang}:${entry.id}`, vocabEntryStep(entry));
  return all;
}

/**
 * Review #768: a restored review (manual bank / word bank) must lie in the run's grade band — the stored grade alone
 * let an item missed under the old, unbanded rules return above the band. A key outside the graded bank (material,
 * unknown manual) keeps the old behaviour. Ungraded vocabulary waits for a verified bank entry. `false` = skip for this run (the director keeps it in the queue).
 */
export function reviewKeyFitsBand(key: string, stepByKey: ReadonlyMap<string, number>, win: { minStep: number; maxStep: number }): boolean {
  const step = stepByKey.get(key);
  if (step === undefined && key.startsWith("vocab:")) return false;
  return step === undefined || (step >= win.minStep && step <= win.maxStep);
}
