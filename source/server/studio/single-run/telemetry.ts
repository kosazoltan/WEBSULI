/**
 * Egyfutásos gyártás — futásonkénti telemetria (docs/specs/2026-10-16-egyfutas-atvilagitas.md, J3; végrehajtás:
 * 2026-10-16-egy-futas-vegrehajtas.md). Állomásonként a fordulók, a javító fordulók, a token (be / gyorsítótár / ki) és az idő; a friss
 * (előzmény nélküli) hívások összesen; a kapuk eseményei; a tartalékváltás. A job `output.telemetry` mezőjébe kerül, utólag visszamérhető.
 */
import { astraCostUsd } from "../../../shared/astra-price";
import { opusCostUsd, runCostUsd, runCostUsdUpper } from "../../../shared/run-budget";
import { LESSON_MODELS } from "../../ai/models";
import { OPEN_ANSWER_RULES_VERSION } from "../../../shared/lesson-experience-score";
import type { ModelReply } from "./conversation";
import { RUN_FIX_REASON_LIMITS, RUN_GATE_RESULT_LIMITS, RUN_VISUALS_LIMITS, type RunFixReason, type RunGateResult, type RunGates, type RunTelemetry, type RunVisuals, type StationTelemetry } from "../../../shared/run-telemetry";

export type { RunFixReason, RunGateResult, RunGates, RunTelemetry, RunVisuals, StationTelemetry } from "../../../shared/run-telemetry";
export { telemetryOf } from "../../../shared/run-telemetry";

const emptyGates = (): RunGates => ({ answerKeyNotes: 0, answerKeyFails: 0, quizBlindRemoved: 0, lektorRemoved: 0, rubricTightened: 0, outputTruncated: 0, lengthOverBudget: false, lengthShortened: false });

/** A futás telemetriájának gyűjtője. `previous`: folytatásnál a megszakadt futás mentett telemetriája (az idő és a számok összeadódnak). */
export class TelemetryRecorder {
  private readonly started: number;
  private readonly stations: Record<string, StationTelemetry>;
  private readonly freshTotals: RunTelemetry["fresh"];
  private readonly models: Set<string>;
  private readonly baseMs: number;
  private readonly usageCost: NonNullable<RunTelemetry["usageCost"]>;
  readonly gates: RunGates;
  private readonly gateResults: RunGateResult[];
  private visuals: RunVisuals | undefined;
  private readonly fixReasons: RunFixReason[];

  constructor(previous?: RunTelemetry | null, private readonly now: () => number = Date.now) {
    this.started = now();
    this.usageCost = { usd: runCostUsd(previous), upperUsd: runCostUsdUpper(previous) };
    this.stations = structuredClone(previous?.stations ?? {});
    this.freshTotals = { ...(previous?.fresh ?? { calls: 0, input: 0, cached: 0, output: 0 }) };
    this.models = new Set(previous?.models ?? []);
    this.baseMs = previous?.totalMs ?? 0;
    this.gates = { ...emptyGates(), ...(previous?.gates ?? {}) };
    this.gateResults = structuredClone(previous?.gateResults ?? []);
    this.visuals = previous?.visuals ? structuredClone(previous.visuals) : undefined;
    this.fixReasons = structuredClone(previous?.fixReasons ?? []);
  }

  /** P-029 S4b: egy javító forduló / bankkísérlet oka — legfeljebb 60 tétel (utána csak számláló), az ok 300 karakterre vágva. */
  addFixReason(r: RunFixReason): void {
    const L = RUN_FIX_REASON_LIMITS;
    if (this.fixReasons.length >= L.reasons) { this.gates.fixReasonsDropped = (this.gates.fixReasonsDropped ?? 0) + 1; return; }
    this.fixReasons.push({ station: r.station, ...(r.section !== undefined ? { section: r.section } : {}),
      ...(r.attempt !== undefined ? { attempt: r.attempt } : {}), reason: r.reason.slice(0, L.reasonChars) });
  }

  /** S3a-1b: az ábrafolt eredménye — legfeljebb 40 eldobott sor, az okok 200 karakterre vágva. */
  recordVisuals(v: RunVisuals): void {
    const L = RUN_VISUALS_LIMITS;
    this.visuals = { proposed: v.proposed, kept: v.kept,
      dropped: v.dropped.slice(0, L.dropped).map((d) => ({ ...d, reason: d.reason.slice(0, L.reasonChars) })), fixRound: v.fixRound,
      ...(v.failure ? { failure: v.failure.slice(0, L.reasonChars) } : {}) };
  }

  /** Egy determinisztikus kapu eredménye (SK szelet) — vágott szövegekkel és listákkal; legfeljebb az utolsó 20 eredmény marad. */
  recordGate(result: RunGateResult): void {
    const L = RUN_GATE_RESULT_LIMITS;
    this.gateResults.push({ gate: result.gate, mode: result.mode, ok: result.ok, metrics: { ...result.metrics },
      problems: result.problems.slice(0, L.problems).map((p) => p.slice(0, L.problemChars)),
      ...(result.missingIds ? { missingIds: result.missingIds.slice(0, L.missingIds) } : {}) });
    if (this.gateResults.length > L.results) this.gateResults.splice(0, this.gateResults.length - L.results);
  }

  /** Egy modellforduló: `fix` = javító forduló az állomáson belül; `fresh` = előzmény nélküli beszélgetésben futott. */
  record(station: string, reply: Pick<ModelReply, "model" | "usage">, ms: number, opts: { fix?: boolean; fresh?: boolean } = {}): void {
    const s = (this.stations[station] ??= { turns: 0, fixTurns: 0, input: 0, cached: 0, output: 0, ms: 0 });
    const input = reply.usage?.input ?? 0;
    const cached = reply.usage?.cachedInput ?? 0;
    const output = reply.usage?.output ?? 0;
    s.turns++; if (opts.fix) s.fixTurns++;
    s.input += input; s.cached += cached; s.output += output; s.ms += Math.max(0, Math.round(ms));
    // P-029 SK3a (review #757): the cache-creation tokens are priced separately (1.25× input) — kept only when present.
    const cacheWrite = reply.usage?.cacheWrite ?? 0;
    if (cacheWrite > 0) s.cacheWrite = (s.cacheWrite ?? 0) + cacheWrite;
    if (opts.fresh) { this.freshTotals.calls++; this.freshTotals.input += input; this.freshTotals.cached += cached; this.freshTotals.output += output; }
    // A hosszú kontextus díja hívásonként dől el, egy állomás modellváltást is tartalmazhat.
    if (reply.model === LESSON_MODELS.primary) {
      const usd = astraCostUsd(input, cached, output, cacheWrite, reply.usage?.cacheWrite12h);
      this.usageCost.usd += usd;
      this.usageCost.upperUsd += usd;
    } else {
      this.usageCost.usd += opusCostUsd(input, cached, output, cacheWrite);
      this.usageCost.upperUsd += opusCostUsd(input, cached, output, input - cached);
    }
    this.models.add(reply.model);
  }

  snapshot(model: string): RunTelemetry {
    const models = [...this.models];
    return { version: 1, model, fallback: models.includes(LESSON_MODELS.fallback), models, totalMs: this.baseMs + Math.max(0, this.now() - this.started),
      usageCost: { ...this.usageCost }, stations: structuredClone(this.stations), fresh: { ...this.freshTotals }, gates: { ...this.gates },
      ...(this.gateResults.length ? { gateResults: structuredClone(this.gateResults) } : {}), rulesVersion: OPEN_ANSWER_RULES_VERSION,
      ...(this.visuals ? { visuals: structuredClone(this.visuals) } : {}),
      ...(this.fixReasons.length ? { fixReasons: structuredClone(this.fixReasons) } : {}) };
  }
}

/**
 * Egy állomás-forduló időmérése és rögzítése (a hiba változatlanul továbbmegy). `reason` (P-029 S4b, review #737): a közvetlenül
 * indított javító forduló oka a `fixReasons`-be — a `runStation` és a bankkísérlet a saját okát maga rögzíti, ott nincs `reason`.
 */
export async function timed(recorder: TelemetryRecorder | undefined, station: string, send: () => Promise<ModelReply>, opts: { fix?: boolean; fresh?: boolean; reason?: string } = {}): Promise<ModelReply> {
  if (opts.reason !== undefined) recorder?.addFixReason({ station, reason: opts.reason });
  const start = Date.now();
  const reply = await send();
  recorder?.record(station, reply, Date.now() - start, opts);
  // Spec 2026-10-20-bank-kimeneti-keret: minden levágott forduló számít (a hívó dönt az újrapróbáról).
  if (recorder && reply.truncated) recorder.gates.outputTruncated = (recorder.gates.outputTruncated ?? 0) + 1;
  return reply;
}
