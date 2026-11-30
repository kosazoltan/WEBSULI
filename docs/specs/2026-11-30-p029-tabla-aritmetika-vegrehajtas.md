# Végrehajtási jegyzet — P-029-TABLA-ARITMETIKA

Terv: docs/specs/2026-11-30-p029-tabla-aritmetika.md

## Lépések

1. Bizonyíték: `D:/tmp/s10/tortek-lesson.json` — a tananyag mondata „A 3/4 táblázatbeli alakjai …: 2-vel: 6/8; 3-mal: 9/16;
   4-gyel: 12/16.”; a térkép `haromnegyed_alakjai` fogalmának idézete `3/4 | 6/8 | 9/16 | 12/16`; a forrásleltár táblázata
   fejléccel (`bővítve 2-vel` …). A S4b definíciója (575. sor) más témájú → külön szelet.
2. RED: `tests/fraction-operation-claims.test.ts` (S10-eset + szerkesztett igaz/hamis esetek, HTML, lecke-blokk, forrás).
3. Kód: `server/studio/tools/fraction-operation-claims.ts`; bekötés `arithmetic-claims.ts`, `source-corrections.ts`,
   `single-run/engine.ts` (`validateLesson`).
4. Ellenőrzés: az új teszt + `arithmetic-false-alarms` (28) + `source-arithmetic-corrections` + a bank / katalógus tesztjei.

## Eltérés a tervtől

- Nincs.
