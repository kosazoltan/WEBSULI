import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// FLAKE-E2E-SA-BC715 (measured 2026-12-01): the forceState question hook used request("trigger"), which keeps the
// director's minGapMs and returns null SILENTLY — the M2 e2e (space-asteroid-play.spec.ts "az 1–4 billentyű") forced its
// second question at question clock 1499.9 ms and lost it (CPU-throttled repro 4/4). The behavioural proof is that e2e test
// under CPU throttling; this guard pins the hook to the gap-free "rescue" path.
test("FLAKE-E2E-SA-BC715: the Space Asteroid forceState question hook uses the gap-free rescue path", () => {
  const src = readFileSync(new URL("../client/src/pages/SpaceAsteroidQuiz.tsx", import.meta.url), "utf8");
  const hook = src.slice(src.indexOf("forceState: (rawPatch)"), src.indexOf("/* ============== Three.js"));
  const ask = hook.slice(hook.indexOf("if (patch.question ||"));
  assert.match(ask.slice(0, 900), /qRef\.current\.request\("rescue",/);
  assert.doesNotMatch(ask.slice(0, 900), /qRef\.current\.request\("trigger",/);
});
