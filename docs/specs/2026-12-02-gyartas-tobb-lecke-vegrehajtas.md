# Végrehajtás: GYARTAS-TOBB-LECKE

Terv: `docs/specs/2026-12-02-gyartas-tobb-lecke.md`

## Lépések
1. Docs (terv + ez).
2. RED: `tests/lesson-split.test.ts` (55b27786 valós szöveg → 2 lecke a két témával; negatívok az élő DB-ből; részkérés, költség,
   felső korlát; a split-kérés sémája; a kártya renderelése jóváhagyás / elutasítás gombbal és költséggel).
3. Kód: `shared/lesson-split.ts`, `shared/run-budget.ts` (alapvonal-konstans), `server/studio/one-step.ts` (split séma),
   `server/studio/lesson-pipeline-routes.ts` (`/lessons/one-step/split`), `client/src/components/studio/LessonSplitCard.tsx`,
   `SourceUploadForm.tsx` (kapuzás: javaslat → jóváhagyás / elutasítás).
4. Kapuk: célzott unit, `npx tsc --noEmit -p .`, `npm run check:test`, eslint, preflight. Fizetős hívás / élő gyártás nincs.

## Eltérés a tervtől
- Nincs.
