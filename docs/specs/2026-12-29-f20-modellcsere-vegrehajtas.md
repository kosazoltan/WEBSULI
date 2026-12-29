# F20 — végrehajtás

1. `server/ai/models.ts`: `LESSON_MODELS`, `LESSON_ROUTER_MODELS`, `ARBITER_MODELS`, `LESSON_EFFORT` (modellenkénti erőfeszítés), plafonok. Teszt: `models-routing`, `cross-family-fallback*`.
2. Egyfutásos beszélgetés: elsődleges Anthropic low, tartalék OpenAI medium; régi mentés folytatása. Teszt: `single-run-conversation`.
3. Internetes gyűjtés: elsődleges Claude, tartalék GPT; mentett források mindkét régi kulccsal olvashatók. Teszt: `web-gather-gpt`.
4. Kvíz, javítás, tartalom-átnézés: modellhez kötött erőfeszítés. Teszt: `cross-family-fallback-b3`, `content-review-lib`.
5. Besoroló, döntőbíró, hírlevél (Anthropic `web_search`). Teszt: `catalog-classify`, `arbiter`, hírlevél.
6. Árak: `run-budget`, `usd-cap`, `content-review`. Teszt: `run-telemetry`, `usd-cap`.
7. Hangok: Gemini, OpenAI-hang, közvetlen ElevenLabs ki; `scribe-v3` (tartalék `gpt-transcribe`) és a Microsoft-tartalékhang be. A szolgáltatófüggetlen szabályok (fizetési hiba megállít, egy film egy hang, türelmes újrapróba) tesztjei az OpenRouter-láncon futnak tovább.
8. Mesélőcsere: `clipVoiceFor(tárgy, évfolyam)`, Bence/Lilla elöl, Csaba/Vera tartalék; `spokenHu` a törtet névvel írja ki. Teszt: `lesson-clip-hang-*`, `hu-kimondas`.
9. `touched-tests` → `gate:push` → külön ág feltöltése. Összevonás és élesítés külön tulajdonosi engedéllyel.
