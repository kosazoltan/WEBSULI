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

- A „Félkész leckék” lista (`DraftLessons.tsx`) ugyanazt a nyers hibaszöveget mutatta (220 karakterre vágva) — itt is a
  `describeWorkflowError` összefoglalója jelenik meg.
- A RED-teszt egy sora a `experienceSchema.shape`-et használta (a séma `superRefine`-os, nincs `shape`) — a kódcommitban
  `glossaryEntrySchema` elemenkénti ellenőrzésre javítva; a mért RED-ok változatlan (hiányzó modul; a fő ágon az 5 fejezetes
  integrációs eset pontosan a élő `too_big … path: ["glossary"]` hibát adja).

## Eredmény

- Célzott teszt 6/6, kapcsolódó bank-/lecke-tesztek 75/75, `tsc` 0, `check:test` 0, eslint 0.

## Review #751

- Tárolt leckéből visszaépített csomag: az összevont (rövidített) szójegyzékre ≥ 1 szó elég (előtte 1 fizetős hívás a 2. építésnél, utána 0).
- Beágyazott Zod-útvonal: a belső lista indexe; a korábbi végrehajtások is összecsukott részletet mutatnak.
- Célzott teszt 7/7, kapcsolódó 80/80.
