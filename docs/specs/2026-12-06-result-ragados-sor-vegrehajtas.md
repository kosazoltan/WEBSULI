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
- (kitöltendő, ha lesz)
