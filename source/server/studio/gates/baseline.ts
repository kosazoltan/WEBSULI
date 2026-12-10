/**
 * P-033 SK5b (docs/specs/2026-12-02-p033-sk5b-kapu-alapvonal.md): the pure part of the gate baseline — summaries without any
 * identifier, title, heading or quoted sample. The live, read-only runner is `scripts/measure/gate-baseline.mts`.
 */
import { budgetAlerts, type BudgetThresholds } from "../../../shared/run-budget";
import type { GateResult } from "./types";
import { SOURCE_VISUAL_SKIP_REASONS } from "../../../shared/source-visuals";

const REASON_MAX = 140;
const SIGNAL = /^jelzés:\s*/u;

const SKIP_REASONS = new Set<string>(SOURCE_VISUAL_SKIP_REASONS);
const QUOTED = "\u0001";

/** Balanced „…” quotes collapsed from the innermost pair outwards; an unclosed quote runs to the end. */
function collapseQuotes(text: string): string {
  let out = text;
  for (let prev = ""; prev !== out;) { prev = out; out = out.replace(/„[^„”]*”/u, QUOTED); }
  return out.replace(/„[^”]*$/u, "„…").split(QUOTED).join("„…”");
}

/**
 * A failure reason without identifiers: quotes, inventory ids (`v3 (table):`), numbers and paths collapsed. Review #807 (B2): quotes are
 * collapsed as balanced pairs (a quoted sample may itself contain a „…” pair), an unclosed quote to the end; the id inside
 * `tétel (<id>)` and a model-written skip reason (`érvénytelen kihagyás (<reason>)`, unless it is on the closed list) become „(…)”.
 */
export function normalizeGateReason(problem: string): string {
  return collapseQuotes(problem)
    .replace(/"[^"]*"/gu, "\"…\"")
    .replace(/^\S+ \((\w+)\):/u, "($1):")
    .replace(/tétel \([^()]*\)/gu, "tétel (…)")
    .replace(/érvénytelen kihagyás \(([^()]*)\)/gu, (m, reason: string) => (SKIP_REASONS.has(reason) ? m : "érvénytelen kihagyás (…)"))
    .replace(/\d+(?:[.,]\d+)?/gu, "N")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, REASON_MAX);
}

/** Review #807 (C3): the live caller passes the run's bank marker whenever it exists — without a version too (a deliberate fail). */
export function releaseRulesOf(bankRules: { version?: string; fingerprint?: string } | null | undefined): { rulesVersion?: string; rulesFingerprint?: string } {
  return bankRules ? { rulesVersion: bankRules.version, rulesFingerprint: bankRules.fingerprint } : {};
}

/**
 * Review #807 (C1): the opener switch (`STUDIO_LESSON_OPENER`) is not stored with the run, and `openingForm` is saved either way —
 * so the variety gate is judged with 0 AND 2 opener blocks. The same verdict → that one; differing → null (not decidable, counted apart).
 */
export function openerAgnosticVerdict(judge: (openerBlocks: number) => GateResult): GateResult | null {
  const off = judge(0);
  const on = judge(2);
  return off.ok === on.ok ? off : null;
}

export type ReasonCount = { reason: string; count: number; lessons: number };
export type GateSummary = { gate: string; n: number; pass: number; passPct: number | null; topReasons: ReasonCount[]; topSignals: ReasonCount[] };

function tally(lists: ReadonlyArray<ReadonlyArray<string>>, top: number): ReasonCount[] {
  const by = new Map<string, ReasonCount>();
  for (const list of lists) {
    const seen = new Set<string>();
    for (const reason of list) {
      const row = by.get(reason) ?? { reason, count: 0, lessons: 0 };
      row.count++;
      if (!seen.has(reason)) { row.lessons++; seen.add(reason); }
      by.set(reason, row);
    }
  }
  return [...by.values()].sort((a, b) => b.lessons - a.lessons || b.count - a.count || a.reason.localeCompare(b.reason)).slice(0, top);
}

/** Per gate: how many inputs pass today, and the most common failure reasons (lessons with the reason first). `jelzés:` rows are signals. */
export function summarizeGate(gate: string, results: ReadonlyArray<Pick<GateResult, "ok" | "problems">>, top = 5): GateSummary {
  const n = results.length;
  const pass = results.filter((r) => r.ok).length;
  const reasons = results.filter((r) => !r.ok).map((r) => r.problems.filter((p) => !SIGNAL.test(p)).map(normalizeGateReason));
  const signals = results.map((r) => r.problems.filter((p) => SIGNAL.test(p)).map((p) => normalizeGateReason(p.replace(SIGNAL, ""))));
  return { gate, n, pass, passPct: n ? Math.round((100 * pass) / n) : null, topReasons: tally(reasons, top), topSignals: tally(signals, top) };
}

const budapestDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" });

/**
 * The run-budget verdict of past runs, exactly as the live path alerts (`budgetAlerts`): every run above the per-run threshold,
 * and the day threshold once per Budapest calendar day. Judged in time order, returned in input order.
 */
export function runBudgetVerdicts(runs: ReadonlyArray<{ costUsd: number; at: string }>, thresholds: BudgetThresholds): GateResult[] {
  const order = runs.map((_, i) => i).sort((a, b) => Date.parse(runs[a].at) - Date.parse(runs[b].at) || a - b);
  const days = new Map<string, { usd: number; sent: boolean }>();
  const out: GateResult[] = new Array(runs.length);
  for (const i of order) {
    const run = runs[i];
    const key = budapestDay.format(new Date(run.at));
    const day = days.get(key) ?? { usd: 0, sent: false };
    const alerts = budgetAlerts({ runUsd: run.costUsd, dayUsdBefore: day.usd, alreadySent: { run: false, day: day.sent } }, thresholds);
    day.usd += run.costUsd;
    if (alerts.includes("day")) day.sent = true;
    days.set(key, day);
    const problems = [
      ...(alerts.includes("run") ? ["futásonkénti költségküszöb túllépve"] : []),
      ...(alerts.includes("day") ? ["napi költségküszöb túllépve"] : []),
    ];
    out[i] = { gate: "runBudget", ok: problems.length === 0, problems, metrics: { costUsd: Math.round(run.costUsd * 100) / 100 } };
  }
  return out;
}
