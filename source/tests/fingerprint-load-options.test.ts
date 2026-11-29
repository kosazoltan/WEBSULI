import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { FP_LOAD_OPTIONS } from "../client/src/lib/fingerprintCache";

// docs/specs/2026-11-29-fp-telemetria-ki.md — the FingerprintJS agent must not send its installation-statistics
// request (m1.openfpcdn.io/.../npm-monitoring); a failing endpoint shows up as a console error on live pages.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("F1: getFingerprint loads the agent with monitoring disabled", () => {
  assert.equal(FP_LOAD_OPTIONS.monitoring, false);
  const src = readFileSync(path.join(root, "client", "src", "lib", "fingerprintCache.ts"), "utf8");
  assert.match(src, /FingerprintJS\.load\(FP_LOAD_OPTIONS\)/);
  assert.doesNotMatch(src, /FingerprintJS\.load\(\)/);
});

test("F2: the installed library gates the npm-monitoring request on options.monitoring", () => {
  const lib = readFileSync(path.join(root, "node_modules", "@fingerprintjs", "fingerprintjs", "dist", "fp.esm.js"), "utf8");
  assert.match(lib, /npm-monitoring/);
  assert.match(lib, /options\.monitoring/);
});
