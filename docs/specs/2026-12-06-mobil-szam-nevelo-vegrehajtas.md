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

## Mérés / ellenőrzés (2026-12-06)

- RED: `node --import tsx --test tests/hu-number.test.ts` → ERR_MODULE_NOT_FOUND, fail 1 (a modul még nincs).
- GREEN: ugyanez → 4 pass, 0 fail (39 táblázatos eset + forrásőr a 4 felületre).
- `npm run check` (nehez.sh) → rc 0; `npm run check:test` (nehez.sh) → rc 0.
- Helyi e2e (eldobható Postgres): `lesson-count-article.spec.ts` + `lesson-clips.spec.ts` → 27 passed.
- Első e2e-kör: a spec szűkített bankkal (13/50) „sérült lecke” képernyőt kapott (a régi 7.4-es szerződés pontosan 45/75-öt,
  ill. a szabványos 59/98-at fogad el) → a spec a `standardFusionFixture` 59/98-as bankját használja (`az 59-ből`, `a 98-ból`).
- eslint a 7 új/változott fájlra → tiszta; `git diff --check` → tiszta.
- Az e2e RED-futása elmaradt (közös nehéz-sor foglalt); a hibás szöveg élőben mérve („15 feladat a 58-ből”).
