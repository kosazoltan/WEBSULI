import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COVERAGE_AUTO_MIN_LESSONS, COVERAGE_AUTO_THRESHOLD_PCT, coverageSummary, decideCoverageSwitch,
} from "../scripts/measure/source-coverage-auto-lib";

/* P-028 S3b-4 auto switch (docs/specs/2026-12-02-p028-s3b4-auto-elesites.md): owner decision 2026-12-02 — enforce the
   source-coverage gate automatically when the free (0 USD, read-only) re-measure reaches ≥80%. */

test("E2: threshold 80%, at least 3 lessons", () => {
  assert.equal(COVERAGE_AUTO_THRESHOLD_PCT, 80);
  assert.equal(COVERAGE_AUTO_MIN_LESSONS, 3);
});

test("E2: enforce only at ≥80% on ≥3 lessons, and only if not already enforce", () => {
  assert.deepEqual(decideCoverageSwitch({ current: "report", n: 5, pass: 4 }), { action: "enforce", reason: "4/5 = 80% ≥ 80%" });
  assert.equal(decideCoverageSwitch({ current: "report", n: 5, pass: 3 }).action, "wait");
  assert.match(decideCoverageSwitch({ current: "report", n: 5, pass: 3 }).reason, /60% < 80%/);
  assert.equal(decideCoverageSwitch({ current: "report", n: 2, pass: 2 }).action, "wait");
  assert.match(decideCoverageSwitch({ current: "report", n: 2, pass: 2 }).reason, /2 < 3/);
  assert.equal(decideCoverageSwitch({ current: "enforce", n: 10, pass: 10 }).action, "already");
  assert.equal(decideCoverageSwitch({ current: null, n: 3, pass: 3 }).action, "enforce");
});

test("E1: summary of gate results", () => {
  assert.deepEqual(coverageSummary("2026-12-05T00:00:00.000Z", [{ ok: true }, { ok: false }, { ok: true }]),
    { since: "2026-12-05T00:00:00.000Z", n: 3, pass: 2, passPct: 66.7 });
  assert.deepEqual(coverageSummary("x", []), { since: "x", n: 0, pass: 0, passPct: null });
});

test("E1: the measure is read-only, filters by --since, no LLM / write", () => {
  const src = readFileSync(join(import.meta.dirname, "../scripts/measure/source-coverage-auto.mts"), "utf8");
  assert.match(src, /withReadOnlyDb/);
  assert.match(src, /published_at >= \$1/);
  assert.match(src, /sourceCoverageGate/);
  assert.doesNotMatch(src, /INSERT|UPDATE|DELETE|anthropic|openai|gemini/i);
});

test("E3/E4/E6: the controller checks the 4 dependency PRs, guards against a deploy, never prints the key", () => {
  const sh = readFileSync(join(import.meta.dirname, "../../scripts/ops/fedettseg-auto-elesites.sh"), "utf8");
  for (const pr of ["810", "815", "817", "818"]) assert.match(sh, new RegExp(`\\b${pr}\\b`));
  assert.match(sh, /STUDIO_SOURCE_COVERAGE_GATE/);
  assert.match(sh, /VÁR-FÜGGŐSÉG/);
  assert.match(sh, /FEDETTSEG-KAPU ENFORCE BEÁLLÍTVA/);
  assert.match(sh, /deploy/i);
  assert.doesNotMatch(sh, /echo[^\n]*\$K\b/);
  assert.doesNotMatch(sh, /set -x/);
});
