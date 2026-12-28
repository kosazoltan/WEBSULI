# Koppintós lecke az 1–2. osztálynak – végrehajtás

Terv: docs/specs/2026-12-28-tananyag-f18-kezdo-kor.md · Ág: `tananyag/f18-kezdo-kor`

1. **`tests/tap-lesson.test.ts` → `shared/tap-lesson.ts`, `shared/tap-round.ts`, `shared/fixtures/tap-lesson.ts`:** K1, K2.
2. **`client/src/tap-lesson/`:** `TapPicture.tsx` (saját rajzok, csoportonkénti számlálás), `TapLessonView.tsx`, `tap-lesson.css`; bekötés a `Preview.tsx`-be.
3. **`server/tap-lessons.ts`, `scripts/content-fix/publish-tap-lesson.mts`:** K6, `tests/tap-lesson-db.integration.ts` (bejegyezve a párhuzamos futtatóba), engedély a `s7-workflow-guard` listában.
4. **`server/routes.ts`, `server/improveAsync.ts`, `FileCard.tsx`:** K5.
5. **`tests/tap-lesson.spec.ts`:** K3, K4 és a zárt lecke; teljes `gate:push`.
