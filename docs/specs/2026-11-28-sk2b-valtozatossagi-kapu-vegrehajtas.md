# Végrehajtás: SK2b — leckeszintű változatossági kapu (report)

Terv: docs/specs/2026-11-28-sk2b-valtozatossagi-kapu.md

## Lépések

1. RED: `tests/variety-gate.test.ts` — sorrend-eltérés → probléma; ábra helye / többlete → nincs; nyitómese-blokkok; try-kiesés.
2. Kód: `variety-gate.ts` (`comparableKinds`, `varietyGate`), `GATE_MODES.variety = "report"`, bekötés az egyfutásos motorba
   (`programAssigned` esetén, hibatűrően). A kapcsolódó tesztek `gateResultsOf` szűrése a kapunévre.
3. Ellenőrzés: célzott tesztek; élő mérés `_variety-scan.mts` (nem kerül a PR-ba).

## Állapot

- [x] RED + kód: a célzott tesztek 128/0 (variety-gate, single-run-engine, lesson-variety-paths, source-coverage-gate,
  source-visuals-flag, variety-metrics).
- [x] élő mérés: 125 fejezetből 1 eltérés (12. fejezet: kiosztva `explain,animate,try,recap`, kész `explain,try,recap`).

## Review-javítás (#674)

- Fejezetszám-ellenőrzés: a kiosztott és az elkészült fejezetek száma egyezzen (elhagyott zárófejezet / terven felüli fejezet → probléma).
- `withoutOpener`: a nyitóblokkok (célkártya + mini mese) közé szúrt ábra nem eltérés.
- Teszt: 3/0 (a régi kódon 2/1); kapcsolódó 83/0; `check:test` 0.
- Élő újramérés: 17 lecke / 130 fejezet → 2 eltérő lecke; az új (ma gyártott) lecke 9 fejezettel készült 5 kiosztott helyett — valós
  eltérés, a report mód jelzi.
