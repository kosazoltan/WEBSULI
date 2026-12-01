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
5. Bekötés még: `server/improve/verify-lesson-method.ts` (javított / webes HTML-lecke: `htmlFractionOperationClaims`).
6. Mérés (ingyenes, helyi): élő 22 lecke (72 716 szöveg-sztring, bank is) → 0 riasztás; S10 törtek-lecke → 1 riasztás (a valódi
   9/16) és a 3. állomás kapuja (`lessonFractionOperationProblems`) a 2. fejezetre 1 hibát ad; szavak-lecke 0. Tesztek: új 32 +
   `arithmetic-false-alarms` 28 zöld; az érintett modulok 73 tesztfájlja 785/785 zöld; tsc 0, `check:test` 0, eslint 0.
7. Review #716 (Codex, Vercel; 3 téma): a címkézett negatív példa („Gyakori hiba: …”, „Ez téves”) és szomszédos tagmondata nem
   állítás; a lépéssor előző eredménye is alaptört; a HTML-whitespace összevonva (soronként írt cellák). +2 teszt; élő 22 lecke 0.

## Eltérés a tervtől

- A javított HTML-lecke ellenőrzése (`verifyLessonMethodHtml`) is bekötve (a terv „HTML-táblázat a lecke tartalmában” pontja).
