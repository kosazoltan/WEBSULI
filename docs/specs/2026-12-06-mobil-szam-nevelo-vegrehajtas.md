# MOBIL-SZAM-NEVELO — végrehajtás

Terv: docs/specs/2026-12-06-mobil-szam-nevelo.md

## Lépések

1. RED: `source/tests/hu-number.test.ts` (a modul még nincs + forrásőr a fix mintákra) és
   `source/tests/lesson-count-article.spec.ts` (mobil E2E a Feladatok/Kvíz fejlécére).
2. Kód: `source/shared/hu-number.ts`; használat: `LessonExperienceView.tsx` (2 hely), `clips/Clip2Player.tsx`,
   `clips/code/CodeClipPlayer.tsx`, `blocks/try-cards.tsx`.
3. Ellenőrzés: célzott unit + spec helyben, `npm run check`, `npm run check:test` (nehez.sh), eslint a változott fájlokra,
   `git diff --check`, preflight.

## Jegyzet

- Élő mérés (0 USD, csak olvasás): `D:/tmp/mobil-ut/leletek.md` K3.
