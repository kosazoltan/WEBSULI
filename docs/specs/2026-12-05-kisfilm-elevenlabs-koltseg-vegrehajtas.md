# KISFILM-ELEVENLABS-KOLTSEG — végrehajtás

Terv: docs/specs/2026-12-05-kisfilm-elevenlabs-koltseg.md

## Lépések

1. RED: `source/tests/kisfilm-elevenlabs-koltseg.test.ts` — tiszta függvények (`elevenLabsCredits`, `elevenLabsUsdPerCredit`,
   `elevenLabsQuota`, `clipTtsOrder` fallback nélkül, `codeClipCostUsd` `ttsUsd`-vel), csonkolt fetch-csel a provider
   (`character-cost` → `usd` a bufferen; `quota_exceeded` + `billingAbort` → `ClipAbortError`, nincs Gemini/OpenAI-hívás;
   `LESSON_CLIP_TTS_FALLBACK=off` → nincs tartalék), és a kódos fejezet `stats.ttsUsd` összegzése.
2. Kód: `server/lesson-clips-tts.ts` (díj-függvények, beállítások), `server/lesson-clips-providers.ts` (ElevenLabs-hívás
   árazása, kvóta-hiba, fallback-off), `server/lesson-clips-code.ts` (mért beszéd-díj a statisztikában és a költségben),
   `server/lesson-clips.ts` (részköltség, kimenet `credits`), `scripts/kisfilm-kod-potlas.mts` (napló, összesítő, keretőr).
3. Ellenőrzés: egyfájlos tesztek (új + `lesson-clips-code`, `lesson-clip-gemini-hang`, `lesson-clip-hang-kvota`,
   `lesson-clip-hang-402`), `tsc`, `check:test` (nehez.sh), eslint; preflight; lánc (LANC_NO_MERGE=1, központi sor).

## Eltérés a tervtől

Nincs.
