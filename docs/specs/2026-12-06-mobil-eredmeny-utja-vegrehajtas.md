# MOBIL-EREDMENY-UTJA — végrehajtás

Terv: docs/specs/2026-12-06-mobil-eredmeny-utja.md

## Lépések

1. RED: `source/tests/lesson-result-summary.test.ts` (összegző + következő-lecke választás; a modulok még nincsenek → bukik) és
   `source/tests/lesson-result-next.spec.ts` (vendég mobil E2E: két gomb, összegző, belépési sor, átvisz / hibákat mutat).
2. Kód: `source/client/src/lesson-runtime/resultSummary.ts` (tiszta összegző), `source/client/src/lib/next-lesson.ts` (tiszta
   választó), `source/client/src/lesson-runtime/lessonNext.tsx` (környezet: a Preview adja a következő tananyagot),
   `LessonExperienceView.tsx` (`Result` + hibaszűrés), `Preview.tsx` (szolgáltató), CSS.
3. Ellenőrzés: célzott unit, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra, `git diff --check`,
   preflight; képernyőkép a helyi dev-szerveren 360×640-on (`D:/tmp/mobileredmeny-kep.png`). Az E2E-t a lánc futtatja.

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K4.
