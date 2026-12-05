# Segéd-LLM OpenRouteren: a független ellenőr (local-review) DeepSeek V4.1 Flash-sel — SEGED-LLM-OPENROUTER

Dátum: 2026-12-04 · Ág: `chore/seged-llm-openrouter`

## Tulajdonosi döntés

Tulajdonosi döntés: 2026-12-04 ~14:20 (GPU szabad, segédfüggvények API-n) — „a GPU legyen szabad … nagyobb a nyereségünk
azzal, hogyha a segédfüggvények API-n keresztül mennek … Open Router-en keresztül DeepSeek V4.1 Flash … a GPU-val történő E2E
gyorsítás időben és költségben sokkal nagyobb előny”.

## Mért kiinduló állapot

- `scripts/qa/gates/local-review.mjs` (a lánc és a `merge-one` független ellenőre; a `local-review-gpt.mjs` a main-en nincs,
  így ez fut) a helyi Ollama `gemma4:26b`-t hívja (`/api/chat`, `num_ctx` 32768). Minden PR-fejre ~20 GB VRAM-ot tölt vissza,
  és a párhuzamosan futó E2E-k böngészőivel osztozik a GPU-n.
- `scripts/qa/gate-e2e.mjs` `releaseGpu()` az E2E előtt üríti az Ollama-modelleket (`GPU_MODELS` = gemma4:26b +
  mxbai-embed-large) — ez MARAD: a Mem0-embedder továbbra is helyi, és egy kézzel betöltött Gemmát is kiüríti.
- Mért (Hermes-agent oldali próbák, 2026-12-04): a `deepseek/deepseek-v4.1-flash` alapból gondolkodik, rövid `max_tokens`
  mellett ÜRES `content`-et ad — `"reasoning": {"enabled": false}` kell; így JSON-módban helyes, rövid választ ad
  (log-osztályozás 44/45 = 97,8% a 45 címkézett élő esetből, ~0,5 s/hívás). Ár: $0.05/M be, $0.48/M ki.

## Terv

1. `local-review.mjs` szolgáltató-választás: `--provider openrouter|ollama`, env `WEBSULI_LOCAL_REVIEW_PROVIDER`; ALAP:
   `openrouter`. Modell-alap szolgáltatónként (`deepseek/deepseek-v4.1-flash` / `gemma4:26b`), a
   `WEBSULI_LOCAL_REVIEW_MODEL` / `--model` felülírja.
2. OpenRouter-hívás a szerver `OpenRouterProvider` mintájára: `https://openrouter.ai/api/v1/chat/completions`, kulcs CSAK
   env-ből (`OPENROUTER_API_KEY`, sosem íródik ki), `HTTP-Referer`/`X-Title` attribúció, `reasoning.enabled=false`,
   `response_format: json_object`, `temperature 0`, `max_tokens 1500`, `seed`.
3. Válasz-besorolás (`classifyOpenRouterResponse`): 401/402/403/404 → elérhetetlen (kilépés 3, mint az álló Ollamánál);
   429/5xx → átmeneti (a meglévő 3 próbás újrapróba); 2xx → `choices[0].message.content`.
4. Kulcs nélkül → kilépés 3 (a lánc meglévő „modell nem érhető el” ága). A helyi Ollama-út `--provider ollama`-val
   változatlanul elérhető (a `--allow-remote` őr és az `/api/tags` próba csak ott fut).
5. A bizonyítékba (`review-<fej>.json`) a `provider` is bekerül; a jelentés első sora a modellt mutatja (változatlan).
6. `gate-e2e.mjs` nem változik (a `releaseGpu()` marad).

## Kockázat

- A diff felhős API-ra megy (a régi őr pont ezt tiltotta helyi alapértéknél). A tulajdonosi döntés ezt engedi; a titkok a
  gitleaks / secrets kapun már a commit előtt kiszűrődnek. Visszaállás egy env-változóval: `WEBSULI_LOCAL_REVIEW_PROVIDER=ollama`.
- A DeepSeek leletminőségét a Gemmáéhoz képest külön mérni kell (a GPT-ellenőr a fő; ez a tartalék / a main-en az egyetlen).
