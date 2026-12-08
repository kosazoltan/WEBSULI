# P-028 S3b-1 — végrehajtás

Terv: docs/specs/2026-12-02-p028-s3b1-szokeret-forrasabra.md

1. docs (ez + a terv).
2. RED: `source/tests/lesson-budget-words.test.ts` — `lessonBudgetText` / `budgetWords` még nem létezik, a motor a forrástáblát
   is a keretbe számolja (rövidítő forduló indul).
3. Kód: `server/studio/lesson-metrics.ts` (`isBudgetExemptBlock`, `lessonBudgetText`, `LessonMetrics.budgetWords`),
   `server/studio/single-run/engine.ts` (a szókeret a futás leltárának azonosítóival mér; a rövidítő kérés csak kihagyott szó
   esetén kap egy kiegészítő mondatot).
4. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

## Eltérés a tervtől

A 2026-11-18-as terv S3b-je egy PR; a szeletméret-szabály miatt négy részre bontva (P-028-S3B1..S3B4). A „szókeret-mondat” a
szerzői promptban (step-io) az S3b-2-be kerül — itt csak a program mérése változik.
