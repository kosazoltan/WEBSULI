# LEARNING-DB-GYORSITAS — végrehajtás

Terv: docs/specs/2026-12-09-learning-db-gyorsitas.md

## Lépések

1. RED: `source/tests/learning-db-parallel.test.ts` (az ütemező modul még nincs; harness-őr a párhuzamos, résenként
   izolált futásra; költségkeret-modell a mért fájlidőkkel).
2. Kód: `source/scripts/learning-db-parallel.ts` (fájllista, `runBounded`, `parseCounts`/`sumCounts`,
   `freshDatabaseStatements`, `makespan`); `source/scripts/run-learning-db-tests.ts` (résenként konténer + sablon-DB +
   fájlonkénti klón, korlátozott párhuzamosság, pufferelt kimenet, összesítés).
3. Ellenőrzés: célzott unit teszt; előtte/utána 2-2 teljes `test:learning-db` futás nehez.sh-hely + repó-zár alatt
   (`D:/tmp/learningdb-run.sh`); `npm run check` + `npm run check:test` (nehez.sh); eslint a változott fájlokra;
   `scripts/qa/gate-e2e.test.mjs` (E2E-REPO-ZAR őr); preflight.

## Mérés / ellenőrzés
