# Végrehajtás: kisfilm — Gemini-hang: hang nélküli válasz újrapróbája

Terv: docs/specs/2026-11-29-kisfilm-gemini-ures-valasz.md

1. `source/server/lesson-clips-tts.ts`: `geminiPcm` hibája megkülönböztethető (`GeminiNoAudioError`, `finishReason`).
2. `source/server/lesson-clips-providers.ts`: a Gemini-lépés hang nélküli válasznál legfeljebb háromszor próbál.
3. Teszt: `tests/lesson-clip-gemini-hang.test.ts` bővítése (RED a kód előtt); tsc 0; a `tests/lesson-clip*.test.ts` zöld.
4. Élő: a hangpótlás naplójában a Gemini-arány a javítás után.
