# JATEK-FIX-IDOLEPES — végrehajtás

Terv: docs/specs/2026-12-03-jatek-fix-idolepes.md

1. RED: `tests/game-loop.test.ts` — lassú képkockán (4/6/10 fps) a játékidő = valós idő (most 20/30/50 lépés/s).
2. Kód: `loop.ts` — `maxSteps` alapértéke `ceil(maxFrameMs / SIM_STEP_MS)`; a régi „legfeljebb 5” állítások a szándékos
   viselkedésváltás szerint pontos új értékre frissülnek (nem lazítás: ugyanolyan pontos egyenlőség).
3. Ellenőrzés: játék-egységtesztek, tsc, check:test, eslint; E2E: brain-rot M9, speed-math-boss, brainrot-play 10× sorban.
4. M9 (mért 5/10 bukás a hurok-javítás után is): `game-mobile-cases/brain-rot-steal.ts` `answerWrong` — a rossz ketrecre bökés
   előtt `data-armed="true"` állapotra vár. Ellenőrzés: `-g M9 --repeat-each=10 --workers=1`.
