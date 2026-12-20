# RESULT-RAGADOS-SOR — végrehajtás (2026-12-06)

Terv: docs/specs/2026-12-06-result-ragados-sor.md

## Lépések
1. Mérés (`tests/zz-diag-resultsor.spec.ts`, nem commitolt diag-másolat, `nehez.sh` + `test:e2e`): 4 játék × 4 viewport,
   gombdobozok + `elementFromPoint` — számok a tervben.
2. RED: `tests/game-win-paths.spec.ts` kis viewportos takarás-teszt (7 játék × 360×640 / 390×600 / 375×667) +
   `tests/result-screen-actions.test.ts` (unit: `extraActions` a gombsorban; forrás-őr a két játékra).
3. Javítás: `ResultScreen` `extraActions` prop; `SpaceAsteroidQuiz.tsx`, `TornadoHunter200.tsx` átkötés.
4. Ellenőrzés: célzott e2e (nehez.sh), unit, `npm run check`, `npm run check:test`, eslint, `git diff --check`, preflight.

## Eltérés a tervtől
- Nincs. A Menü gomb a sorban 52 px magas (a sor közös `min-height: 52px`-e; eddig 48 px).

## Eredmény (mért, javítás után, ugyanaz a diag)
- Space Asteroid 360×640: Menü 411–463, Új kör 473–525, Vissza 535–587, sor 399–607 — mindhárom közepe maga a gomb.
- Tornado 390×600: Tovább 371–423, Újra 433–485, Vissza 495–548, sor 359–568 — mindhárom szabad.
- 390×844 sorrend változatlan (Menü/Tovább → Újra → Vissza), minden gomb szabad.
- RED (bae117f7 előtt a mainen): `game-win-paths -g "kis telefonon"` 2 bukott (asteroid, tornado) / 5 zöld; GREEN: a teljes
  `game-win-paths` + `tornado-j7a` `--repeat-each=2` 62/62 zöld.
