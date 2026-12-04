/**
 * Tételgyár T7.1: a döntőbíró folyamata — determinisztikus ítélet → (nem `ok` esetén) gyorsítótár → napi keret → modell. Minden hiba a
 * determinisztikus ítéletre esik vissza (E2). A függőségek injektálhatók (teszt); a napló csak számokat és állapotot ír, szöveget nem.
 */
import type { OpenTask } from "../../shared/lesson-experience";
import { evaluateOpenAnswer } from "../../shared/lesson-experience-score";
import { logger } from "../lib/logger";
import {
  ARBITER_SYSTEM, arbiterCacheKey, buildArbiterUserMessage, combineVerdicts, parseArbiterVerdict,
  type ArbiterVerdict, type JudgedScore,
} from "./arbiter";
import { filteredVerdict, NEUTRAL_REASON } from "./reason-filter";

export type ArbiterDeps = {
  cacheGet(key: string): Promise<ArbiterVerdict | null>;
  cachePut(key: string, verdict: ArbiterVerdict): Promise<void>;
  /** Atomi foglalás a napi keretből; `false` = a plafon elfogyott. */
  reserveDailyCall(): Promise<boolean>;
  /** A modell JSON-válasza; `{ json, model }` alakban a ténylegesen válaszoló modell neve is (az elsődleges vagy a tartalék). */
  callModel(system: string, user: string): Promise<unknown>;
};

/**
 * Review #241 (P2): kulcsonkénti „egy repülés” — az azonos (feladat + normalizált válasz) párhuzamos kérései egy modellhívást és egy napi
 * keretfoglalást osztanak (dupla beküldés, egy osztály azonos válasza). Folyamaton belüli: az éles szolgáltatás egy példányon fut; több
 * példánynál legfeljebb példányonként egy hívás lehet (a gyorsítótár-írás `onConflictDoNothing`).
 */
const inflight = new Map<string, Promise<ArbiterVerdict | null>>();

async function verdictFor(key: string, input: { task: OpenTask; teaching: string; answer: string }, deps: ArbiterDeps): Promise<{ verdict: ArbiterVerdict | null; cached: boolean }> {
  const cached = await deps.cacheGet(key);
  if (cached) return { verdict: cached, cached: true };
  const running = inflight.get(key);
  if (running) return { verdict: await running, cached: false };
  const call = (async () => {
    if (!(await deps.reserveDailyCall())) {
      logger.warn("[DÖNTŐBÍRÓ] A napi keret elfogyott — a determinisztikus ítélet marad.");
      return null;
    }
    const raw = await deps.callModel(ARBITER_SYSTEM, buildArbiterUserMessage(input.task, input.teaching, input.answer));
    const answered = raw && typeof raw === "object" && "json" in raw && "model" in raw ? raw as { json: unknown; model: string } : { json: raw, model: undefined };
    const parsed = parseArbiterVerdict(answered.json);
    const verdict = parsed && answered.model ? { ...parsed, model: answered.model } : parsed;
    if (!verdict) { logger.warn("[DÖNTŐBÍRÓ] A modell válasza nem értelmezhető — a determinisztikus ítélet marad."); return null; }
    // P-054 J9: only the filtered reason is cached (it is shown to other children with the same answer).
    const clean = filteredVerdict(verdict, input.task.sample);
    await deps.cachePut(key, clean).catch((e) => logger.warn(`[DÖNTŐBÍRÓ] A gyorsítótár írása nem sikerült: ${e instanceof Error ? e.message.slice(0, 120) : "ismeretlen"}`));
    return clean;
  })();
  inflight.set(key, call);
  try { return { verdict: await call, cached: false }; } finally { inflight.delete(key); }
}

export async function judgeOpenAnswer(input: { task: OpenTask; teaching: string; answer: string }, deps: ArbiterDeps): Promise<JudgedScore> {
  const det = evaluateOpenAnswer(input.answer, input.task);
  // E1: teljes pontos vagy üres válaszra nincs döntőbíró.
  if (det.state === "ok" || !input.answer.trim()) return { ...det, source: "pontozó" };
  const key = arbiterCacheKey(input.task, input.answer);
  try {
    const { verdict: raw, cached } = await verdictFor(key, input, deps);
    if (!raw) return { ...det, source: "pontozó" };
    // P-054 J9: a fresh verdict is already filtered in `verdictFor` (filtered once, on write); only a cache entry is filtered on
    // read (it may predate the filter). A rejected (empty) reason becomes the neutral text of its state here, at display time.
    const filtered = cached ? filteredVerdict(raw, input.task.sample) : raw;
    const verdict = { ...filtered, reason: filtered.reason || NEUTRAL_REASON[filtered.state] };
    if (cached) return combineVerdicts(det, verdict, "gyorsítótár");
    const judged = combineVerdicts(det, verdict, "döntőbíró");
    logger.info(`[DÖNTŐBÍRÓ] ítélet: pontozó=${det.state}, döntőbíró=${verdict.state}, végső=${judged.state}`);
    return judged;
  } catch (error) {
    logger.warn(`[DÖNTŐBÍRÓ] Hiba — a determinisztikus ítélet marad: ${error instanceof Error ? error.message.slice(0, 160) : "ismeretlen"}`);
    return { ...det, source: "pontozó" };
  }
}
