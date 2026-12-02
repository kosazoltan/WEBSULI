# Végrehajtási jegyzet — P-029 SK3b

Terv: docs/specs/2026-12-02-p029-sk3b-futaskeret-jelzes.md

## Lépések

1. Hívási pontok: minden modellhívás a `timed(…)`-on megy át (`grep "\.send(" … | grep -v timed` → 0 találat), ezért a guard
   a `TelemetryRecorder`-en ül, és a `timed` hívja előtte / utána.
2. RED: `tests/run-budget-alert.test.ts` (guard, levél, budapesti nap) + `tests/single-run-engine.test.ts` (K1, K2, K5, K6).
3. Kód: `budget-alert.ts`, `telemetry.ts`, `engine.ts`, `live.ts`, `single-run-measure.mts`.

## Eltérés a tervtől

- A szülőterv a guardot a `timed` köré írta; a guard a `TelemetryRecorder.guard` mezőn át jut el a `timed`-hoz (a `timed` minden
  hívója változatlan marad).
