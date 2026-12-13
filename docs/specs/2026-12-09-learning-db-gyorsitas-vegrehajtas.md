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

- Előtte (régi harness, 11eefe36, nehez.sh-hely + repó-zár, `D:/tmp/learningdb-run.sh`): 1. futás 390 teszt / 390 pass /
  0 fail, harness-falióra 328 s; 2. futás 390 / 390 / 0, 447 s. A legfelső szintű tesztek összideje 144 s (1. futás) —
  a futásidő ~56%-a fájlonkénti indítás és előkészítés; a séma + migrációk ~4 s.
- Utána (új harness): 1. futás (82225444 kódja, a másik nehez-helyen egy másik lánc nehéz lépése) 390 / 390 / 0,
  100 s (tesztfázis 95 s); 2. futás (82225444, egy 80 perces kizárólagos E2E utáni torlódásban, a másik helyen egy másik lánc
  nehéz lépése) 390 / 390 / 0, 159 s (tesztfázis 152 s). Medián 130 s = a keret 22%-a; a terhelt futás 26%-a.
- Fájlonkénti idő (utána 1.): advent-routes 63,8 s, advent 37,1, tracks 37,0, partial 23,7, quiz-bank 19,7 … összesen
  347 s → LPT-modell 4 sávon 87 s (a teszt őrzi). A terhelt 2. futásban az advent-routes 100,7 s volt — ez a kritikus út.
- RED (11eefe36): `node --import tsx --test tests/learning-db-parallel.test.ts` → ERR_MODULE_NOT_FOUND, fail 1.
- GREEN (82225444): ugyanez → 8 pass, 0 fail.
- Hibabeültetés másolaton (a munkafa érintetlen): párhuzamosság 1 → 1 fail; minden fájl egy résen → 1 fail; nincs
  korlát → 3 fail; kimaradt fájl → 1 fail; klón TEMPLATE nélkül → 1 fail; elnyelt bukás → 1 fail; harness ismét soros →
  1 fail; keret 900 s → 1 fail.
- `node --test scripts/qa/gate-e2e.test.mjs` → 24 pass (E2E-REPO-ZAR őr: 600 s, repó-zár).
- eslint a 3 forrásfájlra → tiszta.
