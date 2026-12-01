# Végrehajtás: kisfilm — Gemini-hang (Aoede) fő narrátor, OpenAI nova tartalék

Terv: docs/specs/2026-11-29-kisfilm-gemini-hang.md

1. `source/server/lesson-clips-tts.ts`: `clipTtsOrder`, `geminiSpeech`, `openAiSpeech`, `pcmToMp3` (befecskendezhető fetch / futtató).
2. `source/server/lesson-clips-providers.ts`: `clipKeys` + `gemini`; sorrendes `deps.speech` szolgáltatónkénti naplóval; hangkapu-választás.
3. Teszt: `tests/lesson-clip-gemini-hang.test.ts` (RED a kód előtt), a meglévő `tests/lesson-clip*.test.ts` zöld, tsc 0.
4. Élő ellenőrzés: Render-napló `hang: gemini/Aoede`, egyszeri hangpótlás a hang nélküli kész kisfilmekre (költségbecslés előbb).

## Eltérés a korábbi tervtől

A `2026-11-29-kisfilm-piper-hang` terv (Piper / Berta, #686) tulajdonosi döntéssel elvetve; a Piper-kód nem kerül a főágba.
