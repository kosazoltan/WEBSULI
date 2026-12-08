# SEGED-LLM-OPENROUTER — végrehajtás

Terv: docs/specs/2026-12-04-seged-llm-openrouter.md

## Lépések

1. Docs (ez a fájl + a terv).
2. RED: `scripts/qa/gates/local-review.test.mjs` — alapértelmezett szolgáltató `openrouter`, alapmodell
   `deepseek/deepseek-v4.1-flash`; a kérés `reasoning.enabled=false`, JSON-mód, kulcs a fejlécben; `classifyOpenRouterResponse`
   besorolás; `reviewChunk` hamis OpenRouter-szerverrel. Mért bukás: hiányzó exportok / gemma4:26b alap.
3. Kód: `local-review.mjs` szolgáltató-választás + OpenRouter-hívás; `docs/agent-szabalyok.md` 3. pont frissítése.
4. Ellenőrzés: `node --test scripts/qa/gates/*.test.mjs` (nehez.sh), `git diff --check`, preflight, élő próba egy kis diffen.

## Eltérés a tervtől

- nincs
