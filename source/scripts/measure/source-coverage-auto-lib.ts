/**
 * P-028 S3b-4 auto switch (docs/specs/2026-12-02-p028-s3b4-auto-elesites.md). Owner decision 2026-12-02: the source-coverage
 * gate goes to `enforce` automatically once the free (read-only, already published lessons) re-measure reaches ≥80%.
 */
export const COVERAGE_AUTO_THRESHOLD_PCT = 80;
export const COVERAGE_AUTO_MIN_LESSONS = 3;

export type CoverageSummary = { since: string; n: number; pass: number; passPct: number | null };
export type CoverageDecision = { action: "enforce" | "wait" | "already"; reason: string };

export function coverageSummary(since: string, results: ReadonlyArray<{ ok: boolean }>): CoverageSummary {
  const n = results.length;
  const pass = results.filter((r) => r.ok).length;
  return { since, n, pass, passPct: n ? Math.round((pass / n) * 1000) / 10 : null };
}

export function decideCoverageSwitch(input: { current: string | null; n: number; pass: number }): CoverageDecision {
  if (input.current === "enforce") return { action: "already", reason: "STUDIO_SOURCE_COVERAGE_GATE=enforce already" };
  if (input.n < COVERAGE_AUTO_MIN_LESSONS) {
    return { action: "wait", reason: `too few lessons since the dependencies went live: ${input.n} < ${COVERAGE_AUTO_MIN_LESSONS}` };
  }
  const pct = Math.round((input.pass / input.n) * 1000) / 10;
  return pct >= COVERAGE_AUTO_THRESHOLD_PCT
    ? { action: "enforce", reason: `${input.pass}/${input.n} = ${pct}% ≥ ${COVERAGE_AUTO_THRESHOLD_PCT}%` }
    : { action: "wait", reason: `${input.pass}/${input.n} = ${pct}% < ${COVERAGE_AUTO_THRESHOLD_PCT}%` };
}
