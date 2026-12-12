import test from "node:test";
import assert from "node:assert/strict";
import { GATE_MODES, SOURCE_COVERAGE_GATE_ENV, gateMode } from "../server/studio/gates/config";

/* docs/specs/2026-12-02-p028-s3b4-fedettseg-kapcsolo.md (P-028 S3b-4): the source-coverage gate stays `report` by default (measured
   1/15 pass on the live inventory lessons); an env switch makes it `enforce` without a code change. */

test("S3b-4 E1/E3: default stays report; missing or invalid env value keeps the default", () => {
  assert.equal(SOURCE_COVERAGE_GATE_ENV, "STUDIO_SOURCE_COVERAGE_GATE");
  assert.equal(GATE_MODES.sourceCoverage, "report");
  assert.equal(gateMode("sourceCoverage", undefined, {}), "report");
  for (const bad of ["on", "szigorú", "", "1"]) assert.equal(gateMode("sourceCoverage", undefined, { [SOURCE_COVERAGE_GATE_ENV]: bad }), "report", bad);
});

test("S3b-4 E2: the env switch sets the mode (case and spaces ignored)", () => {
  assert.equal(gateMode("sourceCoverage", undefined, { [SOURCE_COVERAGE_GATE_ENV]: "enforce" }), "enforce");
  assert.equal(gateMode("sourceCoverage", undefined, { [SOURCE_COVERAGE_GATE_ENV]: " ENFORCE " }), "enforce");
  assert.equal(gateMode("sourceCoverage", undefined, { [SOURCE_COVERAGE_GATE_ENV]: "off" }), "off");
  assert.equal(gateMode("sourceCoverage", undefined, { [SOURCE_COVERAGE_GATE_ENV]: "report" }), "report");
});

test("S3b-4 E2: without an explicit env argument the process environment is read", () => {
  const previous = process.env[SOURCE_COVERAGE_GATE_ENV];
  try {
    process.env[SOURCE_COVERAGE_GATE_ENV] = "enforce";
    assert.equal(gateMode("sourceCoverage"), "enforce");
    delete process.env[SOURCE_COVERAGE_GATE_ENV];
    assert.equal(gateMode("sourceCoverage"), "report");
  } finally {
    if (previous === undefined) delete process.env[SOURCE_COVERAGE_GATE_ENV]; else process.env[SOURCE_COVERAGE_GATE_ENV] = previous;
  }
});

test("S3b-4 E4: the run's own override wins over the env switch", () => {
  const env = { [SOURCE_COVERAGE_GATE_ENV]: "enforce" };
  assert.equal(gateMode("sourceCoverage", { sourceCoverage: "report" }, env), "report");
  assert.equal(gateMode("sourceCoverage", { sourceCoverage: "off" }, env), "off");
  assert.equal(gateMode("sourceCoverage", { sourceCoverage: "szigorú" as never }, env), "enforce", "invalid override → env");
});

test("S3b-4 E5: the switch does not touch the other gates", () => {
  const env = { [SOURCE_COVERAGE_GATE_ENV]: "off" };
  assert.equal(gateMode("release", undefined, env), GATE_MODES.release);
  assert.equal(gateMode("ttsPresence", undefined, env), GATE_MODES.ttsPresence);
  assert.equal(gateMode("variety", undefined, env), GATE_MODES.variety);
});
