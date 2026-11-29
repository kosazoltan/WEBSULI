import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { FP_LOAD_OPTIONS } from "../client/src/lib/fingerprintCache";

// docs/specs/2026-11-29-fp-telemetria-ki.md — the FingerprintJS agent must not send its installation-statistics
// request (m1.openfpcdn.io/.../npm-monitoring); a failing endpoint shows up as a console error on live pages.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("F1: getFingerprint loads the agent with frozen, monitoring-disabled options", () => {
  assert.equal(FP_LOAD_OPTIONS.monitoring, false);
  assert.ok(Object.isFrozen(FP_LOAD_OPTIONS), "a caller cannot re-enable monitoring");
  const src = readFileSync(path.join(root, "client", "src", "lib", "fingerprintCache.ts"), "utf8");
  assert.match(src, /FingerprintJS\.load\(FP_LOAD_OPTIONS\)/);
  assert.doesNotMatch(src, /FingerprintJS\.load\(\)/);
});

test("F2: the installed library really skips the npm-monitoring request when monitoring is false", async () => {
  const opened: string[] = [];
  class SpyXhr { open(_m: string, url: string) { opened.push(url); } send() {} }
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, XMLHttpRequest: g.XMLHttpRequest, random: Math.random };
  g.window = {};
  g.XMLHttpRequest = SpyXhr;
  Math.random = () => 0; // the library samples 0.1% of loads — force the sampled branch
  try {
    const lib = await import(pathToFileURL(path.join(root, "node_modules", "@fingerprintjs", "fingerprintjs", "dist", "fp.esm.js")).href);
    // load() fires the monitoring request synchronously, before any await; the rest needs a DOM, so its rejection is ignored.
    lib.load(FP_LOAD_OPTIONS).catch(() => {});
    assert.deepEqual(opened, [], "no monitoring request with FP_LOAD_OPTIONS");
    lib.load({}).catch(() => {});
    assert.equal(opened.length, 1, "control: the default options do send it");
    assert.match(opened[0], /npm-monitoring/);
  } finally {
    g.window = saved.window;
    g.XMLHttpRequest = saved.XMLHttpRequest;
    Math.random = saved.random;
  }
});
