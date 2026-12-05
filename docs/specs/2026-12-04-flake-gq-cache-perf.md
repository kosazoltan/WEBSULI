# FLAKE-GQ-CACHE-PERF — deterministic cache check instead of a wall-clock ratio

Status: plan 2026-12-04 (owner #320/#321: fix recurring failures at the root, fast).

## Measured root cause
`source/tests/game-quiz-contract-cache.test.ts` (b) asserted `second < first * 0.05` with wall-clock timings.
push20d `gate:full` 2026-12-04: `első 64.6 ms, második 3.3 ms` → 5.1 % → FAIL (unit-tests 5702/1).
The second pass is NOT free: every hit still runs the guard (WeakMap lookup + 5 field compares), whose real cost is
~3–5 % of an evaluation — the threshold sits on the true ratio, so the test fails whenever the evaluation itself is
measured a bit fast (JIT, cache warm). Retrying or best-of-N (the 11-28 attempt) cannot fix that.

## Fix
- `shared/game-quiz-contract.ts`: a module counter of real evaluations (cache misses) + `playableEvaluationCount()`
  (read-only, for tests and diagnostics). No behaviour change.
- Test (b) asserts the cache property deterministically: the first pass over 6000 fresh objects evaluates exactly 6000
  times, the second pass over the same objects evaluates 0 times. This is the property the spec 10.1 timing was a proxy
  for; it is strictly stronger (a cache that re-evaluates even once fails), and load-independent.
- (a), (c), (d) unchanged.
