import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { FP_LOAD_OPTIONS } from "../client/src/lib/fingerprintCache";

// docs/specs/2026-11-29-fp-telemetria-ki.md — the FingerprintJS agent must not send its installation-statistics
// request (m1.openfpcdn.io/.../npm-monitoring); a failing endpoint shows up as a console error on live pages.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const libUrl = pathToFileURL(path.join(root, "node_modules", "@fingerprintjs", "fingerprintjs", "dist", "fp.esm.js")).href;

type FpLib = { load(options?: Record<string, unknown>): Promise<unknown> };
type LoadCalls = { opened: string[]; parked: number; resourcesBefore: string[]; resourcesAfter: string[] };

function countOf(resources: string[], kind: string): number {
  return resources.filter((r) => r === kind).length;
}

// Calls load() with every option set inside a spy browser environment and restores the globals afterwards.
// docs/specs/2026-12-04-flake-fp-teszt-beragadas.md — without a DOM, load() continues after its synchronous
// monitor() call (setTimeout → source loading → MessageChannel loop breaks). That continuation ran after the
// globals were restored and could leave a ref'd MessagePort open, so the test process never exited.
// The spy window therefore offers a requestIdleCallback that parks the callback and never runs it: load() stops
// right after monitor(), nothing is scheduled, and the pending promise keeps nothing alive.
async function loadInSpyEnvironment(optionSets: Record<string, unknown>[]): Promise<LoadCalls> {
  const opened: string[] = [];
  let parked = 0;
  class SpyXhr { open(_m: string, url: string) { opened.push(url); } send() {} }
  const g = globalThis as Record<string, unknown>;
  const saved = { window: g.window, XMLHttpRequest: g.XMLHttpRequest, random: Math.random };
  g.window = { requestIdleCallback: () => { parked += 1; } };
  g.XMLHttpRequest = SpyXhr;
  Math.random = () => 0; // the library samples 0.1% of loads — force the sampled branch
  try {
    const lib = (await import(libUrl)) as FpLib;
    const resourcesBefore = process.getActiveResourcesInfo();
    // load() fires the monitoring request synchronously, before any await; the rest needs a DOM, so its rejection is ignored.
    for (const options of optionSets) lib.load(options).catch(() => {});
    const resourcesAfter = process.getActiveResourcesInfo();
    return { opened, parked, resourcesBefore, resourcesAfter };
  } finally {
    g.window = saved.window;
    g.XMLHttpRequest = saved.XMLHttpRequest;
    Math.random = saved.random;
  }
}

test("F1: getFingerprint loads the agent with frozen, monitoring-disabled options", () => {
  assert.equal(FP_LOAD_OPTIONS.monitoring, false);
  assert.ok(Object.isFrozen(FP_LOAD_OPTIONS), "a caller cannot re-enable monitoring");
  const src = readFileSync(path.join(root, "client", "src", "lib", "fingerprintCache.ts"), "utf8");
  assert.match(src, /FingerprintJS\.load\(FP_LOAD_OPTIONS\)/);
  assert.doesNotMatch(src, /FingerprintJS\.load\(\)/);
});

test("F2: the installed library really skips the npm-monitoring request when monitoring is false", async () => {
  const withOptions = await loadInSpyEnvironment([FP_LOAD_OPTIONS]);
  assert.deepEqual(withOptions.opened, [], "no monitoring request with FP_LOAD_OPTIONS");
  const control = await loadInSpyEnvironment([{}]);
  assert.equal(control.opened.length, 1, "control: the default options do send it");
  assert.match(control.opened[0], /npm-monitoring/);
});

test("F3: the spy load() schedules no asynchronous continuation that could outlive the test", async () => {
  const calls = await loadInSpyEnvironment([FP_LOAD_OPTIONS, {}]);
  assert.equal(calls.parked, 2, "each load() parks its continuation in requestIdleCallback");
  for (const kind of ["Timeout", "MessagePort", "Immediate"]) {
    assert.equal(
      countOf(calls.resourcesAfter, kind),
      countOf(calls.resourcesBefore, kind),
      `load() must not leave a pending ${kind} behind the restored globals`,
    );
  }
});
