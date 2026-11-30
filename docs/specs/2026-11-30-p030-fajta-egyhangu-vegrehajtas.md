# Végrehajtás: P-030-FAJTA-EGYHANGU — ábrafajta-egyhangúság

Terv: docs/specs/2026-11-30-p030-fajta-egyhangu.md

## Lépések

1. Fixture: az S10 tárolt vázlata (fejezetcímek, `plannedBlocks`, ábrajavaslatok) és a kész lecke ábrafajtái
   (`tests/fixtures/s10-szavak-vazlat.json`, forrás: `D:/tmp/s10/single-run-measure-szavak.json`).
2. RED: `tests/visual-kind-plan.test.ts` — `planVisualKinds` az S10 vázlatra (max arány ≤ 40%), `kindRebalanceTargets` a
   tárolt leckére; `tests/visual-kind-rebalance.test.ts` — a célzott javító forduló (hamis küldővel).
3. Kód: `shared/visual-kind-plan.ts` (terv + célok + promptsor), `server/studio/visual-kind-rebalance.ts` (javító forduló),
   `server/studio/step-io.ts` (ábrakészítő promptsor + `animatorKindPlan`), `server/studio/single-run/engine.ts` (bekötés).

## Eltérés / pontosítás a tervhez

- (kitöltendő a megvalósítás után)
