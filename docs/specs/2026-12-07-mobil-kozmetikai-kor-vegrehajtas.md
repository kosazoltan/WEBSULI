# MOBIL-KOZMETIKAI-KOR — végrehajtás

Terv: docs/specs/2026-12-07-mobil-kozmetikai-kor.md

## Lépések

1. RED: `source/tests/mobil-kozmetika.test.ts` (C1a, C1b, C2, C3b, C5).
2. Kód:
   - C1a: `shared/lesson-experience-score.ts` (`NO_ANSWER_REASON`, `verdictHeadline`, üres válasz a `evaluateOpenAnswer`-ben),
     `client/src/lesson-runtime/LessonExperienceView.tsx` (fejléc).
   - C1b: `shared/hu-part-label.ts` (új), `shared/answer-value.ts` (tanulói üzenetek).
   - C2: `client/src/lesson-runtime/clips/ClipEndContinue.tsx` (új), `Clip2Player.tsx`, `code/CodeClipPlayer.tsx`, CSS.
   - C3b: `server/material-viewport.ts` (új), `server/routes.ts` (teljes HTML ág).
   - C5: `client/src/index.css`, `components/ClassroomBadge.tsx`, `lesson-runtime/clips/code/code-clip.css`.
3. Ellenőrzés: célzott unit, eslint a változott fájlokra, `git diff --check`, preflight (benne check / check:test).

## Jegyzet

- Élő mérés: `D:/tmp/mobil-ut/leletek.md` C1–C6. Tartalmi tételek (C3a, C6) csak listázva.
