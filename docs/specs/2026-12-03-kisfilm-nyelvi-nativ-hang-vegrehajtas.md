# KISFILM-NYELVI-NATIV-HANG — végrehajtási jegyzet

Terv: docs/specs/2026-12-03-kisfilm-nyelvi-nativ-hang.md

## Sorrend
1. docs (ez + terv) → 2. RED tesztek (`tests/lesson-clip-nyelvi-nativ-hang.test.ts`) → 3. kód:
   `shared/clip-lang.ts` (nyelvkonfig, jelölés-elemző), `shared/hu-numbers.ts` (jelölt szegmens kihagyása), `shared/clip-scene.ts`
   (`langSpans`), `server/lesson-clips-code.ts` (prompt-blokk csak nyelvi leckénél, elemzés, szegmentált hang),
   `server/lesson-clips.ts` (hangkapu-korrekció, `unifyVoice` szövege), `server/lesson-clips-tts.ts` (`mp3Concat`),
   `server/lesson-clips-providers.ts` (natív idegen lánc) → 4. audit + újrahangosító szkript → 5. fizetős próba (≤1 USD).

## Eltérés a tervtől
- Az ElevenLabs-ág (KISFILM-HANG-TERMESZETES) nincs a mainen, nincs távoli ága sem: erre épül, egy PR-ban.

## Ellenőrzés
Célzott tesztek + `npx tsc --noEmit -p .` + `npm run check:test` + eslint a változott fájlokra + preflight; teljes kapu a láncban.
