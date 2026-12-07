import { test } from "node:test";
import assert from "node:assert/strict";

// S9 (docs/specs/2026-12-07-forras-regex-tesztek.md, LANC-ELAKADAS-GYOKEROK K20 (g)): no new test may check source TEXT with a
// regex without a written reason (`forras-regex-indok:`); the 2026-12-07 baseline only shrinks. Runs in gate:stage (every
// *-guard.test.ts) and in the preflight (gates.config.json preflightTests).
test("forrás-regex őr: nincs új, indok nélküli forrás-regex teszt; az alapvonal nem nőtt és nincs elavult sora", async () => {
  const { scan } = await import("../../scripts/qa/forras-regex-or.mjs");
  const r = scan();
  assert.deepEqual(r.violations.map((v) => v.file), [], "new source-regex test(s): rewrite as behaviour or add `forras-regex-indok: <reason>`");
  assert.deepEqual(r.stale, [], "stale baseline entries: node scripts/qa/forras-regex-or.mjs --alapvonal-szukit");
  assert.equal(r.grown, false, "the baseline may only shrink");
  assert.equal(r.ok, true);
});
