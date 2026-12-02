# FLAKE-E2E-SA-BC715 — végrehajtás

Terv: docs/specs/2026-12-01-flake-e2e-sa-mingap.md

## Lépések

1. RED: `source/tests/space-asteroid-play.spec.ts` — új teszt: válasz után azonnal (a rés alatt) kényszerített második kérdés
   kristályai látszanak; plusz forrásőr: a `forceState` kérdés-kérése `"rescue"`.
2. Kód: `client/src/pages/SpaceAsteroidQuiz.tsx` `forceState`: `request("rescue", …)`.
3. Ellenőrzés: az új teszt + a 428-as M2 teszt `--repeat-each` futása CPU-lassítás nélkül és 6× lassítással (próba, nem commitolt).
