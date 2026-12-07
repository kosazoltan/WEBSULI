# MOBIL-KIEG-KETERTELMU — végrehajtás

Terv: docs/specs/2026-12-07-mobil-kieg-ketertelmu.md

## Lépések

1. RED: `source/tests/fill-blank-math.test.ts` (a modul még nincs; gyártási kapu + forrásőr).
2. Kód: `source/shared/fill-blank-math.ts`; bekötés: `shared/try-scoring.ts` (`generatedTryProblems`),
   `client/src/lesson-runtime/blocks/try-blocks.tsx` (`FillBlank`).
3. Ellenőrzés: célzott unit, `npm run check` + `npm run check:test` (a preflight futtatja), eslint a változott fájlokra,
   `git diff --check`, preflight.
4. 0 USD élő felmérés (csak olvasó DB) az érintett publikált leckékről.

## Jegyzet

- Élő mérés: `D:/tmp/mobil-ut/leletek.md` K6; a blokk az élő DB-ből olvasva (lecke `c6e58c75…`, 5. fejezet, 5. blokk).
