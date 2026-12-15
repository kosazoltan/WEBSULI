# JATEK-VEZERLO-OLDALCSERE — végrehajtás

Terv: docs/specs/2026-12-12-jatek-vezerlo-oldalcsere.md

1. RED: `tests/game-handedness.test.ts` (isLookZone R3), `tests/game-handedness.spec.ts` (`expectSides`: jobbkezes → joystick jobb).
2. Kód: a tükrözés a JOBBKEZES beállításhoz kerül — a `[data-hand="left"]` CSS-szabályok `[data-hand="right"]`-re
   (`client/src/index.css` `.game-touch-layer`, `SpaceAsteroidQuiz` `.sa-controls`, `BlockCraftQuiz` `.bc-touch-layer` /
   `.bc-runes`, `BrainRotSteal` `.br-controls` / `.br-main`), Tornádó `flex-row-reverse` a jobbkezesre, `isLookZone` tükrözve;
   a Kockavadász kérdés-sáv számítása (`belowBand`) az új oldalra.
3. Ellenőrzés: egységtesztek, a `game-handedness` E2E telefonos projektje helyben, typecheck, lint, lánc.

4. A GameShell a joystick oldalát kapja meg. A HUD és a kérdés fejléce csak a joystickos játékokban tükröződik. A két oldali biztonsági sávot külön számoljuk.
5. Mindkét kézzel mérjük a szünet helyét, az újratöltést, a másik játékban tárolt kézválasztást és a kétujjas kamerakezelést. Zöld kapuk után az éles felületet is ellenőrizzük. Visszaállási pont az előző main.
6. A kérdésfejléc a React-portálban is kövesse a keretben beállított kezet. Külön mérjük az Aszteroida és a Cunami kérdés közbeni szünetét mindkét kézzel.
