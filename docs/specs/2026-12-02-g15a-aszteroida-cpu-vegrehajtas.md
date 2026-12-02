# G-15a CPU — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-g15a-aszteroida-cpu.md

## Lépések
1. docs → 2. RED: `tests/space-asteroid-warmup.test.ts` (forrásőr: az előmelegítés nem `dispose`-ol, a válasz-kristály és a
   lövedék / lökéshullám is a csoportban van, egy valódi rajzolás `postFx.render()`-rel, késleltetve) → 3. kód a
   `SpaceAsteroidQuiz.tsx` előmelegítő blokkjában → 4. mérés előtte/utána, célzott tesztek, tsc, check:test, eslint, preflight.

## Mérés
(kitöltve a kódcommitban)
