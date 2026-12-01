# Terv: SK2b — leckeszintű változatossági kapu (report)

Szülőterv: docs/specs/2026-11-18-tananyag-gyartas-minoseg-vegrehajtas.md (SK2 5. pont). Előzmény: SK2a (#664, mérőszám).

## Mért tény (2026-11-28, élő DB, csak olvasás)

- 16 program által kiosztott lecke, 125 fejezet (`_variety-scan.mts`). A szabálypróbák eltérésszáma: 47 → 25 → 1.
- Az ábrák (`animate`) helye és a terven felüli ábra a fejezetek ~20%-ában eltér (forrásábra, ábrakészítő, második ábra) — ez
  nem rontja a változatosságot; a nem-ábra blokkok sorrendje viszont szinte mindig a kiosztott.

## Cél

- KAPU (report): a kész fejezet nem-ábra blokksora pontosan a kiosztott (`plannedBlocks`), az ábrák száma legalább a kiosztott;
  a nyitómese blokkjai (célkártya + mini mese) az 1. fejezet elé kerülnek; a kiosztott `tryKind` try-blokkja kieshet.
- JELZÉS: try-arány < 1/3, egy ábrafajta > 40% (`kindShareProblems`), a régi bátorító nyitás darabszáma (csak számlálás —
  tulajdonosi döntés 2026-11-22, „NINCS LEVÁGÁS”).
- `GATE_MODES.variety = "report"`; az egyfutásos motor a közzétett leckén méri és telemetriába írja; `enforce` csak az S10 után.

## Nem cél

- Javító forduló vagy közzététel-tiltás (az `enforce` külön döntés).
- A régi `feat/tgm-sk2-v2` ág kapuja (élő mérés nélkül készült; elvetve, AG-TRIAZS).

## Érintett fájlok

- `source/server/studio/gates/variety-gate.ts` (új), `gates/config.ts`, `single-run/engine.ts`.
- Tesztek: `tests/variety-gate.test.ts` (új), `single-run-engine`, `lesson-variety-paths`, `source-coverage-gate`, `source-visuals-flag`.

## Elfogadás (EARS)

- HA a kész fejezet nem-ábra sorrendje eltér a kiosztottól, AKKOR a kapu problémát jelez (report módban a lecke közzétehető).
- HA csak ábra helye / száma (≥ kiosztott) tér el, AKKOR nincs probléma.
- A kapu hibája a gyártást nem állítja meg (`gateErrors` számláló).
