import { singleChoiceProblems } from "./single-choice-check";
import { isCaseContrastItem, optionKeyFor } from "./option-key";

/** The lesson and every compatible game accept exactly the same choice contract. */
/** `feedbackPerOption` (optional): STUDIO-OPCIO-NAGYBETU-DUP — it can prove that letter case is the content (same key as the lesson checker). */
export type ChoiceQuestion = { prompt: string; options: string[]; correctIndex: number; feedbackPerOption?: string[] };
/**
 * Kanban #101: az ellenőrzés drága (`singleChoiceProblems`), a játékok pedig ugyanazt a (lekérdezés-gyorsítótárban közös)
 * tétel-objektumot többször szűrik — pl. a tananyag megérkezésekor a teljes, már ellenőrzött bankot újra. Az eredmény csak a
 * tétel `prompt` / `options` / `correctIndex` (és review #800 óta a `feedbackPerOption`) tartalmától függ, ezért objektum-identitás szerint
 * gyorsítótárazható. Őr: a bejegyzés ezeket a mezőket (az `options` tömb referenciáját és hosszát) is tárolja; ha valaki a tételt helyben módosítja, újra kiértékelődik.
 * Nem észlelhető: egy opció-szöveg helyben átírása ugyanabban a tömbben — a hívók nem írnak helyben (#491 review, 2. pont).
 * WeakMap: a bejegyzés a tétellel együtt szabadul (a szerveren minden lekérdezés új objektumot ad → tartós memória nincs).
 */
const playableCache = new WeakMap<object, { ok: boolean; prompt: unknown; options: unknown; length: number; correctIndex: unknown; feedback: unknown }>();
/** FLAKE-GQ-CACHE-PERF: real evaluations (cache misses) — lets tests check the cache deterministically, not by wall clock. */
let playableEvaluations = 0;
export function playableEvaluationCount(): number {
  return playableEvaluations;
}

export function isPlayableQuestion<T>(value: T): value is T & ChoiceQuestion {
  if (!value || typeof value !== "object") return false;
  const q = value as Partial<ChoiceQuestion>;
  const length = Array.isArray(q.options) ? q.options.length : -1;
  const hit = playableCache.get(value);
  if (hit && hit.prompt === q.prompt && hit.options === q.options && hit.length === length && hit.correctIndex === q.correctIndex && hit.feedback === q.feedbackPerOption) return hit.ok;
  const ok = evaluatePlayable(value);
  playableEvaluations++;
  playableCache.set(value, { ok, prompt: q.prompt, options: q.options, length, correctIndex: q.correctIndex, feedback: q.feedbackPerOption });
  return ok;
}

/** A gyorsítótár nélküli ellenőrzés (a teszt ezzel veti össze a gyorsítótárazott utat). */
export function evaluatePlayable(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const q = value as Partial<ChoiceQuestion>;
  // Review #800: the per-option feedback (when the item carries it) proves a deliberate case contrast — same key as the lesson checker.
  const feedback = Array.isArray(q.feedbackPerOption) && q.feedbackPerOption.every((f): f is string => typeof f === "string") ? q.feedbackPerOption : undefined;
  return typeof q.prompt === "string" && q.prompt.trim().length > 0
    && Array.isArray(q.options) && q.options.length >= 3 && q.options.length <= 4
    && q.options.every(o => typeof o === "string" && o.trim().length > 0)
    && new Set(q.options.map(optionKeyFor(isCaseContrastItem(typeof q.prompt === "string" ? q.prompt : "", feedback), o => o.normalize("NFC").trim().toLocaleLowerCase("hu")))).size === q.options.length
    && Number.isInteger(q.correctIndex) && q.correctIndex! >= 0 && q.correctIndex! < q.options.length
    // Spec 2026-09-29 (egy-helyes-valasz, E5): a bizonyíthatóan nem pontosan-egy helyes opciós (régi) sor nem játszható.
    && singleChoiceProblems({ prompt: q.prompt, options: q.options, correctIndex: q.correctIndex!, ...(feedback ? { feedback } : {}) }).length === 0;
}

/** Legacy exports contain one copy per game. Do not bias selection towards those copies.
 * Source identity and answer/explanation are preserved; similar prompts are not merged.
 */
export function uniqueQuizContent<T extends ChoiceQuestion & { id?: string; questionVersion?: string; sourceMaterialId?: string | null; explanation?: string | null }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter(q => {
    const key = q.id && q.questionVersion ? `canonical:${q.id}`
      : JSON.stringify([q.sourceMaterialId ?? null, q.prompt.normalize("NFC").trim(), q.options, q.correctIndex, q.explanation ?? null]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
