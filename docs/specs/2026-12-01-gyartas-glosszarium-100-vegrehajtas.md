# GYARTAS-GLOSSZARIUM-100 — végrehajtás

Terv: docs/specs/2026-12-01-gyartas-glosszarium-100.md

## Lépések

1. RED: `source/tests/gyartas-glosszarium-100.test.ts` — `mergeLessonGlossary` (duplikátum, korlát, körbenjárás),
   `buildLessonExperience` 5 fejezetes nyelvleckén (126 helyett ≤ 100, nincs `ZodError`), `describeWorkflowError` a
   képernyőkép JSON-jára, `WorkflowGraph` renderelés nyers JSON nélkül.
2. Kód: `shared/lesson-experience.ts` (`LESSON_GLOSSARY_MAX`, `mergeLessonGlossary`), `shared/workflow-error.ts`
   (`describeWorkflowError`), `server/studio/experience-builder.ts` (bekötés + `logger.warn`),
   `client/src/components/studio/WorkflowGraph.tsx` (olvasható hiba + összecsukott részlet).
3. Ellenőrzés: egyfájlos teszt, `tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight.

## Eltérés a tervtől

Nincs.
