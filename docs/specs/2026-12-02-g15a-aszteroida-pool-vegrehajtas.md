# G-15a POOL — végrehajtási jegyzet

Terv: docs/specs/2026-12-02-g15a-aszteroida-pool.md

## Lépések
1. docs (ez + terv) → 2. RED: `tests/space-asteroid-pool.test.ts` (slot-allokátor + szabadlista + bekötés-őr) → 3. kód:
   `client/src/lib/spaceAsteroid/instancePool.ts` (tiszta allokátorok), `client/src/lib/spaceAsteroid/rockInstances.ts`
   (InstancedMesh-vödrök), bekötés a `SpaceAsteroidQuiz.tsx`-be; mérő forgatókönyv `scripts/perf/measure-game-frames.mjs`.
4. Mérés előtte/utána (lent), célzott tesztek, tsc, check:test, eslint, preflight.

## Mérés
(kitöltve a kódcommit után)
