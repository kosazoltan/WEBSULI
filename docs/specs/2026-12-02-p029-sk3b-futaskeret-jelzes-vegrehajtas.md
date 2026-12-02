# Végrehajtási jegyzet — P-029 SK3b

Terv: docs/specs/2026-12-02-p029-sk3b-futaskeret-jelzes.md

## Lépések

1. Hívási pontok: minden modellhívás a `timed(…)`-on megy át (`grep "\.send(" … | grep -v timed` → 0 találat), ezért a guard
   a `TelemetryRecorder`-en ül, és a `timed` hívja előtte / utána.
2. RED: `tests/run-budget-alert.test.ts` (guard, levél, budapesti nap) + `tests/single-run-engine.test.ts` (K1, K2, K5, K6).
3. Kód: `budget-alert.ts`, `telemetry.ts`, `engine.ts`, `live.ts`, `single-run-measure.mts`.

## Mérések

- RED (`a7f36751`): `run-budget-alert.test.ts` modul-hiány (1 fail); `single-run-engine.test.ts` SK3b: K1, K5, K6 bukik (K2 a régi
  kódon triviálisan zöld — regresszióőr).
- Kód után: `run-budget-alert.test.ts` 9/9, `single-run-engine.test.ts` 79/79 (K1: a hívásszám küszöb fölött is azonos, 1 levél,
  1 `runBudget` sor; K5: 2 hívás után a 3. nem indul, `gateStop`, job `error`, a beszélgetés mentve), `run-budget.test.ts` 5/5,
  `run-telemetry` 6/6, a `live.ts`-t importáló tesztek (document-source, regi-anyag-studio, s7-review-203, source-image-crops,
  source-visuals-flag, studio-extractor) zöldek; `tsc --noEmit -p .` 0, `check:test` 0, eslint tiszta.
- Élő napi összeg (`liveRunBudget().dayState`): csak `output->'telemetry'` / `'budgetAlert'` olvasás, `jsonb_exists(output,
  'singleRun')` szűrés — élő DB-n NEM futtatva (írásvédett mérés a beolvadás után; a hibája fail-open, csak futásonkénti jelzés).

## Eltérés a tervtől

- A szülőterv a guardot a `timed` köré írta; a guard a `TelemetryRecorder.guard` mezőn át jut el a `timed`-hoz (a `timed` minden
  hívója változatlan marad).
