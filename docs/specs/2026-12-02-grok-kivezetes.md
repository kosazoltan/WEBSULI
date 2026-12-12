# GROK-KIVEZETES — Grok (xAI) nyelvi modell kivezetése a WEBSULI-ból

Feladat-DB: GROK-KIVEZETES. Tulajdonosi utasítás (2026-12-02, szó szerint): „bármilyen profilban, bármilyen folyamatban,
bárhol grok ügynököt használsz, azt kötelező érvénnyel cseréld le GPT-6.2 SOL-ra, medium efforttal. […] kötelező kivenni a
Grok mesterséges intelligencia ügynököt.”

## Mért állapot (2026-12-02, origin/main 5a2c6a3a)
- Kód: egyetlen nyelvi szerep (szerző, lektor, döntőbíró, vak megoldó, tartalék, osztályozó, hírlevél, kisfilm-forgatókönyv,
  borítószöveg) sem Grok: elsődleges `claude-opus-5-5`, ellentétes családú tartalék `gpt-6.1-sol` (medium), kisfilm-/
  borítószöveg `anthropic/claude-haiku-5.5`.
- Viszont a választó MÉG ENGEDI a Grokot: `providerForModel("x-ai/…" | "grok-…")` → `xai` útvonal (`https://api.x.ai/v1`,
  `XAI_API_KEY`), a `LEGACY_MODEL_*` env-felülírás bármilyen azonosítót átenged. Egy env-változó vagy egy jövőbeli
  konstans-csere tehát csendben visszahozhatja a Grokot.
- Render env (websuli-api-eu): nyelvi modellt választó változó nincs; az egyetlen Grok-érték a `LESSON_CLIP_VIDEO_MODEL`
  (VIDEÓMODELL, nem nyelvi ügynök — ennek a PR-nak nem tárgya, külön tulajdonosi döntés).

## Cél / viselkedés
1. Tiltólista-őr (`server/ai/model-guard.ts`): `isBlockedLanguageModel(id)` igaz minden `x-ai/…`, `grok-…`, `…/grok-…`
   azonosítóra (kis-/nagybetűtől függetlenül). `assertAllowedLanguageModel(id)` ilyenkor `BlockedModelError`-t dob
   magyar hibaüzenettel, amely megnevezi a helyettesítőt: `gpt-6.2-sol` (medium effort).
2. `providerForModel` a tiltott azonosítóra hibát dob (az `xai` útvonal nyelvi modellre nem választható) — így
   `studioConnection`, `createStudioProvider`, `createStudioStepProvider` (lektor is), `studioModelReady`, `improveAsync`
   sem építhet Grok-klienst.
3. `resolveLegacyModel`: Grok `LEGACY_MODEL_*` env-felülírás → hibanapló + a kódbeli alapérték (nem Grok); a felülírás
   nem kerül a választóba.
4. Regressziós őr-teszt: minden kódbeli nyelvimodell-konstans és tartaléklista (LESSON_MODELS, CROSS_FAMILY_FALLBACK,
   LEGACY_MODELS, CLASSIFIER_MODELS, NEWSLETTER_MODEL, BLIND_SOLVER_MODEL, ARBITER_*, SINGLE_RUN_*, CLIP_TEXT_MODEL,
   COVER_TEXT_MODEL) nem tiltott.
5. A videómodell (`LESSON_CLIP_VIDEO_MODEL`, OpenRouter `/videos`) NEM esik az őr alá (nem nyelvi modell; külön döntés).
6. A GPT-6.2-SOL elérhetőségét mérni kell (1 próbahívás, közvetlen OpenAI, `reasoning_effort: medium`).

## Nem cél
- A meglévő `gpt-6.1-sol` tartalék cseréje (nem Grok; külön döntés).
- Alacsony szintű provider-osztályok (`OpenAIProvider` `xai` vendor-paraméter) eltávolítása — a választó már nem jut el
  hozzájuk; kódtörlés külön takarítás.

## Elfogadás
- RED: a tesztek a javítás előtt buknak (a választó Grokot ad / nem dob).
- GREEN: célzott tesztek, `npx tsc --noEmit -p .`, `npm run check:test`, eslint a változott fájlokra, preflight zöld.
