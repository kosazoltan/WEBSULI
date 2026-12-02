# KISFILM-HANG-NAPI-KVOTA — végrehajtás

Terv: docs/specs/2026-12-02-kisfilm-hang-napi-kvota.md

## Lépések

1. RED: `source/tests/lesson-clip-hang-napi-kvota.test.ts` — hamis 429 (`GenerateRequestsPerDayPerProjectPerModel`) törzzsel:
   egy Gemini-kérés, OpenAI-hang `billingAbort` mellett is, második mondat / új példány Gemini nélkül, egy naplósor, Pacific-
   napforduló, fájlos állapot másik „folyamatból”, percenkénti 429 újrapróba, `only: "gemini"` hiba, filmen belüli egység.
2. Kód: `source/server/lesson-clips-tts-quota.ts` (Pacific-nap, állapot, fájl), `lesson-clips-tts.ts` (`geminiDailyQuotaId`,
   `GeminiDailyQuotaError`), `lesson-clips-providers.ts` (429-kezelés, lánc-kihagyás, napló), `scripts/kisfilm-ujrahang.mts`
   (kvóta-megállás, zárvárás).
3. A 2026-12-01-es KISFILM-HANG-KVOTA teszt FreeTier-NAPI esetei a döntés szerint átírva (megállás helyett átváltás + 🚨 sor).

## Eltérés a tervtől

- Nincs érdemi eltérés. A régi KISFILM-HANG-KVOTA teszt két `FreeTier`-napi esete a nem-napi `FreeTier` (percenkénti) azonosítóra
  került — a fizetési riasztás / `billingAbort` útja így továbbra is tesztelt, a napi eset az új tesztfájlban van.
- Mérés (munkafa, élő DB csak olvasva): `kisfilm-ujrahang.mts --since 2026-11-30T23:00:00Z --dry` → 1365 kódos kisfilm vár.
