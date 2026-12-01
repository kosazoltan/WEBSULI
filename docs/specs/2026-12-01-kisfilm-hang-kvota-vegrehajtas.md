# KISFILM-HANG-KVOTA — végrehajtás

Terv: docs/specs/2026-12-01-kisfilm-hang-kvota.md

## Lépések

1. RED: `source/tests/lesson-clip-hang-kvota.test.ts` — csonkolt fetch: Gemini 429 FreeTier/PerDay törzzsel → `billingAbort`
   mellett `ClipAbortError` és nincs OpenAI-hívás; nélküle egy riasztás + Nova; kvóta-azonosító nélküli 429 → Nova, abort nincs;
   `geminiBillingQuota` tiszta függvény (FreeTier / PerDay / fizetős percenkénti / szemét).
2. Kód: `server/lesson-clips-tts.ts` (`geminiBillingQuota`), `server/lesson-clips-providers.ts` (429-törzs olvasása a
   Gemini-hangnál, a fizetési-hiba felismerés kiterjesztése).
3. Ellenőrzés: egyfájlos tesztek (`lesson-clip-hang-kvota`, `lesson-clip-hang-402`, `lesson-clip-gemini-hang`), `tsc`,
   `check:test`, eslint; preflight; lánc (LANC_NO_MERGE=1).

## Eltérés a tervtől

Nincs.
