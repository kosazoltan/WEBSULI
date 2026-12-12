# KISFILM-HANG-TERMESZETES — végrehajtás

Terv: docs/specs/2026-12-02-kisfilm-hang-elevenlabs.md

## Lépések

1. RED: `source/tests/lesson-clip-hang-elevenlabs.test.ts` (hangválasztás évfolyam szerint, sorrend a kapcsolóval és nélküle,
   OpenRouter-kéréstörzs, tartaléklánc Csaba → Vera → Gemini → OpenAI, hangegység, karakterár) és
   `source/tests/hu-kimondas.test.ts` (képletek, ionok, mértékegységek, tizedes, negatív szám, negatív esetek, becslő).
2. Kód: `shared/hu-numbers.ts` (átalakító), `shared/clip-style.ts` (`clipVoiceForClassroom`, `clipAltVoice`),
   `server/lesson-clips-tts.ts` (új nevek, sorrend, OpenRouter-törzs, karakterár), `server/lesson-clips-providers.ts` (két új
   beszélő, ≤ 2 párhuzamos), `server/lesson-clips.ts` / `server/lesson-clips-code.ts` (évfolyam-hang, `ttsUsd` a
   költségnaplóban), `docs/fejezet-kisfilmek-hasznalat.md` (kapcsoló).
3. Ellenőrzés: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight; lánc a
   központi LÁNC-SORBA.
4. Mérés: 2 kódos kisfilm helyben (≤ 1 USD), `D:/tmp/kisfilm-hang/eles-proba/`.

## Eltérés a tervtől

Nincs.
