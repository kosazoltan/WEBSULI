# KISFILM-HANG-KVOTA — a Gemini ingyenes / napi kvótája (HTTP 429) nem lehet csendes Nova-tartalék

**Feladat:** KISFILM-HANG-KVOTA (szülő: KISFILM-KODBOL-POTLAS)
**Dátum:** 2026-12-01
**Állapot:** terv

## Mért ok

2026-12-01 12:10 (a #734 után) a kisfilm-pótlás 2 fejezetes Gemini-próbája: 7 jelenet `hang: gemini/Aoede`, utána
`gemini-hang: HTTP 429` → `openai/nova` → „vegyes hang a fejezetben” → az egész fejezet Nova-hangon készült. Közvetlen
mérőhívás (14 egymás utáni rövid kérés, 12:12) a 429-es válasz `error.details[].violations[].quotaId` mezőjével:
`GenerateRequestsPerMinutePerProjectPerModel-FreeTier` (érték 3) és `GenerateRequestsPerDayPerProjectPerModel-FreeTier`
(érték 10, `retryDelay` ~71 000 s). A kulcs projektje tehát INGYENES szinten van (a 402 helyett most 429 jön): ez nem átmeneti
torlódás, hanem fizetési / keret-ügy. A #734 csak a 402-t ismeri fel, így a pótlás ismét csendben Nova-hangon gyártana
(~2000 fejezet, ~17 600 hangkérés — napi 10 fér bele).

## Cél

- A Gemini-hang 429-es válaszának törzséből a kvóta-azonosító (`quotaId`) kiolvasása (csak az azonosító, szűrt karakterekkel;
  a nyers törzs nem kerül naplóba).
- Ha a kvóta ingyenes szintű (`FreeTier`) vagy napi (`PerDay`): a hiba `gemini-hang: HTTP 429 kvóta (<quotaId>)` — ezt a
  hanglánc a 402-vel azonosan kezeli: egyszeri hangos riasztás (`🚨 … FIZETÉSI HIBA`), `billingAbort` mellett
  `ClipAbortError` (a pótlás megáll, az ok az összesítőben), nélküle a tartalékhang szól.
- Percenkénti fizetős-szintű 429 (nincs `FreeTier` / `PerDay`) marad átmeneti hiba: újrapróba, majd tartalék.

## Nem-cél

- A `fetchPatiently` újrapróbáinak átírása (a 2 felesleges kérés ~7,5 s — elhanyagolható).
- A `retryDelay` szerinti várakozás percenkénti korlátnál (külön mérés kellene fizetős szinten).
- A Gemini-projekt számlázásának rendezése (tulajdonosi teendő).

## EARS-elfogadás

- WHEN a Gemini-hang HTTP 429-et ad `...PerDay...-FreeTier` kvóta-azonosítóval és `billingAbort` igaz, THEN `ClipAbortError`
  a kvóta-azonosítóval, és más szolgáltató nem hívódik.
- WHEN ugyanez `billingAbort` nélkül történik, THEN egy `logger.error` „FIZETÉSI HIBA” riasztás, és a tartalékhang szól.
- WHEN a 429-es válasz kvóta-azonosító nélküli (vagy fizetős percenkénti), THEN nincs megszakítás: a tartalékhang szól.
- WHEN a törzs nem JSON vagy hiányzik, THEN a hiba `gemini-hang: HTTP 429` (régi viselkedés).
