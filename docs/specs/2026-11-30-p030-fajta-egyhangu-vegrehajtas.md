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

- A terv a vázlat MINDEN fejezetére szól (nem csak az `animate`-et tervezőkre): az S10-vázlatban 2 fejezet `plannedBlocks`-ában
  nincs `animate`, a kész leckében mégis mind a 12 fejezetnek van ábrája (az ábrakészítő szabálya: minden fejezetben legalább egy).
- Tantárgyi ajánlás súlya: első fajta 2, többi 1 pont, tartalmi találat 2 pont — így a tartalom dönt (3/2/1 súllyal az S10-en a
  `sentenceParts` a tartalmi illeszkedés nélkül is megelőzte a `venn`-t).
- Mért eredmény az S10 vázlatán: wordBuilder 4, venn 4, process 3, sentenceParts 1 — max 4/12 = 33%; a tárolt leckére 8 célzott
  csere (a tervben wordBuilderre szánt 4 fejezet ábrája marad).
- A fejezetenkénti ábratervező (`buildSectionDesignerPrompt`) nem az egyfutásos gyártás útja — nem változott.
- Motorszintű (5+ fejezetes) teszt nincs: a tesztkörnyezet egyetlen fogalmú vázlatából a motor 2 fejezetet tart meg; a bekötés a
  tiszta modulon (`rebalanceVisualKinds`, valódi `applyVisualPatch` + séma + `checkAnimatorResult`) és a promptsoron mérve.
